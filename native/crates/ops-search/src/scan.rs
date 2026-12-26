//! Bounded, no-follow traversal. Declared exclusions differ from unobserved gaps.
//!
//! Two entry points share the same accounting: [`Scan::walk`] is the live
//! traversal, and [`Scan::walk_indexed`] asks an `FsDataSource` for candidates
//! first and falls back to the walk when the source cannot prove a complete
//! answer. Both produce the same items, counters and `scanComplete` result, so a
//! caller never sees which path served the page.
use super::*;
use crate::candidates::{self, Outcome};
use cap_fs_ext::MetadataExt;
use cap_std::fs::File;
use ops_index::{EnumBudget, FsDataSource};
use ops_protocol::search::TruncatedBy;
use std::{
    collections::BTreeMap,
    io::Read,
    time::{Duration, Instant, UNIX_EPOCH},
};

pub const MAX_SCAN_FILES: usize = 10_000;
pub const SCAN_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_SCAN_BYTES: usize = 256 * 1024 * 1024;
pub(crate) const MAX_FILE_BYTES: usize = 32 * 1024 * 1024;
const MAX_WALK_ENTRIES: usize = 100_000;

/// Which traversal produced a request's observed entries.
///
/// The kind is chosen once per request, before the first page is scanned, and
/// every page of a continuation binds it (see `paging::Cursor`). `Walk` is the
/// default and the only kind the pre-G2 code paths use; `Index` means the page
/// was produced from revalidated index candidates by [`Scan::walk_indexed`].
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SourceKind {
    /// The live, no-follow traversal.
    #[default]
    Walk,
    /// Revalidated index candidates with a walk fallback.
    Index,
}

impl SourceKind {
    /// Token prefix that binds a continuation to this kind.
    pub const fn token_prefix(self) -> &'static str {
        match self {
            Self::Walk => "s1",
            Self::Index => "s2",
        }
    }

    /// The kind a continuation token names, when it names one.
    ///
    /// A page must resume the traversal that produced its snapshot, so the
    /// prefix (not the caller) decides which cursor domain page two validates.
    pub fn from_token(token: &str) -> Option<Self> {
        match token.split(':').next() {
            Some("s1") => Some(Self::Walk),
            Some("s2") => Some(Self::Index),
            _ => None,
        }
    }
}

/// What the walk knows about one entry.
///
/// The enumeration reports all of it (including the file id), so the walk hands this to
/// its caller instead of a handle query per entry. `from_cap` is the fallback for the
/// platforms whose enumeration reports names only, and for indexed candidates.
#[derive(Clone, Copy, Debug)]
pub struct EntryMeta {
    /// Size in bytes.
    pub len: u64,
    /// Last write time in nanoseconds since the Unix epoch.
    pub mtime_ns: Option<u128>,
    /// Whether the entry is a directory.
    pub dir: bool,
    /// Volume identity of the directory the entry was found in.
    pub dev: u64,
    /// The entry's file id on that volume.
    pub ino: u64,
}

impl EntryMeta {
    /// Read the same facts from a handle query.
    pub fn from_cap(metadata: &cap_std::fs::Metadata) -> Self {
        let mtime_ns = metadata
            .modified()
            .ok()
            .and_then(|time| time.into_std().duration_since(UNIX_EPOCH).ok())
            .map(|time| time.as_nanos());
        Self {
            len: metadata.len(),
            mtime_ns,
            dir: metadata.is_dir(),
            dev: metadata.dev(),
            ino: metadata.ino(),
        }
    }

    /// Last write time in milliseconds, as the tool reports it.
    pub fn modified_ms(&self) -> Option<u128> {
        self.mtime_ns.map(|ns| ns / 1_000_000)
    }
}

pub struct Scan {
    /// Directory queries use the walk; file indexes cannot prove empty entries.
    pub include_directories: bool,
    pub profile: crate::profile::Profile,
    pub scanned: usize,
    pub skipped: usize,
    pub reasons: BTreeMap<String, usize>,
    pub gap_examples: Vec<Value>,
    pub gap: bool,
    pub failed: usize,
    pub stopped: Option<TruncatedBy>,
    /// Traversal that produced this scan's observations.
    pub source: SourceKind,
    /// The last validated parent directory handle, with the path it belongs to.
    ///
    /// A directory is scanned contiguously, so one entry is enough: every file in it
    /// reuses the handle instead of re-resolving the whole ancestor chain per file.
    parent_dir: Option<(std::path::PathBuf, cap_std::fs::Dir)>,
    /// Whether a walk is running: the handle cache lives only inside one walk, so a
    /// scan never keeps a directory open after it returns.
    in_walk: bool,
    /// The credential policy prepared for this walk: normalising thirteen roots per entry
    /// costs more than the traversal that asks.
    deny: Option<ops_protocol::DenyIndex>,
    /// Read each directory's files ahead of the visitor, in parallel: the walk already knows
    /// the names, so the opens overlap the traversal instead of following it.
    pub read_ahead: bool,
    /// Size of the entry the walk is currently handing to its visitor, when the
    /// enumeration reported it. A read of that entry can then skip the handle query that
    /// only exists to learn the same size.
    known_regular: Option<u64>,
    /// Bytes read ahead of the walk, keyed by the path the walk will hand out.
    ///
    /// Opening a file costs 172 us on this host and reading it 20 us, so a caller that
    /// knows the paths can overlap the opens while the walk is still running. The walk
    /// stays the only authority: these bytes are consumed once, in walk order, and an
    /// entry the caller did not preload takes the ordinary path.
    preloaded: std::collections::HashMap<std::path::PathBuf, Vec<u8>>,
    /// Whether ordinary dot-prefixed directories are traversed.
    ///
    /// The caller sets this from its own arguments; `Scan::new()` keeps the
    /// historical answer. It lifts only [`dotdir`]: the plugin's own sidecars
    /// stay invisible to every selection tool regardless, so a directory-wide
    /// `ops_replace` can never rewrite an update lock or read a half-written
    /// temporary.
    pub include_hidden: bool,
    pub hash: Sha256,
    started: Instant,
    timeout: Duration,
    max_files: usize,
    max_depth: usize,
    entries: usize,
    bytes: usize,
}
impl Scan {
    pub fn new() -> Self {
        Self {
            include_directories: false,
            profile: crate::profile::Profile::new(),
            scanned: 0,
            skipped: 0,
            reasons: BTreeMap::new(),
            gap_examples: Vec::new(),
            gap: false,
            failed: 0,
            stopped: None,
            source: SourceKind::Walk,
            parent_dir: None,
            in_walk: false,
            deny: None,
            read_ahead: false,
            known_regular: None,
            preloaded: std::collections::HashMap::new(),
            include_hidden: false,
            hash: Sha256::new(),
            started: Instant::now(),
            timeout: SCAN_TIMEOUT,
            max_files: MAX_SCAN_FILES,
            max_depth: MAX_DEPTH,
            entries: 0,
            bytes: 0,
        }
    }
    pub fn running(&mut self) -> bool {
        if self.stopped.is_none() && self.started.elapsed() >= self.timeout {
            self.skip("time-limit", false, true);
            self.stopped = Some(TruncatedBy::Time);
        }
        self.stopped.is_none()
    }
    /// Time left before the scan deadline.
    fn remaining(&self) -> Duration {
        self.timeout.saturating_sub(self.started.elapsed())
    }
    pub fn skip(&mut self, reason: &str, file: bool, gap: bool) {
        *self.reasons.entry(reason.into()).or_default() += 1;
        self.skipped += usize::from(file);
        self.gap |= gap;
        if gap && !matches!(reason, "oversized" | "invalid-encoding") {
            self.failed += 1;
        }
    }
    fn skip_at(&mut self, reason: &str, path: &Path, file: bool) {
        self.skip_error(reason, reason, path, file);
    }
    fn skip_error(&mut self, reason: &str, code: &str, path: &Path, file: bool) {
        self.skip(reason, file, true);
        if self.gap_examples.len() < 2 {
            self.gap_examples.push(json!({"code":code,"path":path}));
        }
    }
    fn skip_io(&mut self, reason: &str, path: &Path, file: bool, error: &std::io::Error) {
        // Normalize OS-specific errno values without exposing unstable OS messages.
        let code = match error.raw_os_error() {
            #[cfg(windows)]
            Some(206) => "ENAMETOOLONG",
            #[cfg(windows)]
            Some(1921) => "ELOOP",
            #[cfg(unix)]
            Some(1) => "EPERM",
            #[cfg(target_os = "linux")]
            Some(36) => "ENAMETOOLONG",
            #[cfg(target_os = "linux")]
            Some(40) => "ELOOP",
            #[cfg(target_os = "macos")]
            Some(63) => "ENAMETOOLONG",
            #[cfg(target_os = "macos")]
            Some(62) => "ELOOP",
            _ => match error.kind() {
                std::io::ErrorKind::PermissionDenied => "EACCES",
                std::io::ErrorKind::NotFound => "ENOENT",
                _ => "IO_ERROR",
            },
        };
        self.skip_error(reason, code, path, file);
    }
    pub fn complete(&self) -> bool {
        !self.gap && self.stopped.is_none()
    }
    /// The entry's metadata, read through the no-follow handle.
    ///
    /// Called only for entries that survive filtering, because the enumeration already
    /// classified the rest. The handle query is what the display and the stamps use, so a
    /// failure here is the same `unreadable-entry` gap the walk always reported.
    fn entry_metadata(
        &mut self,
        directory: &cap_std::fs::Dir,
        name: &str,
        child: &Path,
    ) -> Option<cap_std::fs::Metadata> {
        let started = self.profile.start();
        let metadata = directory.symlink_metadata(name);
        self.profile.record("relativeMetadata", started);
        match metadata {
            Ok(metadata) => Some(metadata),
            Err(error) => {
                self.skip_io("unreadable-entry", child, false, &error);
                None
            }
        }
    }

    pub fn stamp(&mut self, path: &Path, meta: &EntryMeta) {
        self.hash.update(
            serde_json::to_vec(&json!([
                path,
                meta.dev,
                meta.ino,
                meta.len,
                meta.mtime_ns,
                meta.dir
            ]))
            .unwrap(),
        );
    }
    /// Open a file through the parent directory handle the previous read used.
    ///
    /// `checked()` re-opens and re-stats every ancestor component on each call. For a
    /// directory scan that is the whole cost: 581 files under `lib/` spent 927 ms of a
    /// 1.2 s grep there, while the OS charges 9 ms to stat and 76 ms to read the same
    /// files. A scan visits one directory's files contiguously, so one validated handle
    /// per directory is enough, and the guarantee does not move: the leaf is still opened
    /// with `FollowSymlinks::No` through a pinned handle.
    fn open_file(&mut self, path: &Path) -> Result<File> {
        let parent = path.parent().unwrap_or_else(|| Path::new(""));
        let leaf = path
            .file_name()
            .and_then(|value| value.to_str())
            .ok_or_else(|| Failure::new("INVALID_ARGUMENT", "Non-UTF8 path"))?;
        if self.in_walk {
            if let Some((cached, directory)) = self.parent_dir.as_ref() {
                if cached == parent {
                    // The enumeration already reported this entry as a regular file, and the
                    // no-follow open still refuses a reparse point that appeared since: the
                    // second and third metadata queries read_via exists for would only repeat
                    // what the walk knows.
                    return match self.known_regular {
                        Some(_) => file_path::open_known(directory, leaf),
                        None => file_path::read_via(directory, leaf),
                    };
                }
            }
        }
        let target = file_path::checked(
            path.to_str()
                .ok_or_else(|| Failure::new("INVALID_ARGUMENT", "Non-UTF8 path"))?,
        )?;
        let file = match self.known_regular {
            Some(_) => file_path::open_known(&target.parent, &target.name)?,
            None => file_path::read_via(&target.parent, &target.name)?,
        };
        if self.in_walk {
            self.parent_dir = Some((parent.to_path_buf(), target.parent));
        }
        Ok(file)
    }
    /// Hand the read a file the caller already opened and read in walk order.
    pub fn preload(&mut self, path: std::path::PathBuf, bytes: Vec<u8>) {
        self.preloaded.insert(path, bytes);
    }

    /// The parent directory handle the walk is currently reading from.
    /// Read one directory's files into the preload map before the visitor asks for them.
    ///
    /// Only files the caller would actually be handed are read: the pattern filter runs here
    /// too, because reading a directory's unfiltered files costs more than the opens it saves.
    /// Small directories keep the sequential path; spawning threads for four files is slower.
    fn read_ahead(
        &mut self,
        directory: &cap_std::fs::Dir,
        display: &Path,
        names: &[(String, Option<crate::EntryAttributes>)],
        root: &Path,
        patterns: &patterns::Patterns,
        request: &Request,
    ) {
        const MIN_TASKS: usize = 4;
        const WIDTH: usize = 16;
        const MAX_TASKS: usize = 256;
        const PREFETCH_BUDGET_BYTES: u64 = 32 * 1024 * 1024;
        let mut tasks: Vec<(cap_std::fs::Dir, String, std::path::PathBuf)> = Vec::new();
        let mut budget: u64 = 0;
        for (name, listed) in names {
            let Some(attributes) = listed else { continue };
            if attributes.directory || attributes.reparse || attributes.len > MAX_FILE_BYTES as u64 {
                continue;
            }
            let child = display.join(name);
            if !patterns.matches(root, &child) || request.denies_path(&child) {
                continue;
            }
            let Ok(handle) = directory.try_clone() else { continue };
            budget = budget.saturating_add(attributes.len);
            tasks.push((handle, name.clone(), child));
            if tasks.len() >= MAX_TASKS || budget >= PREFETCH_BUDGET_BYTES {
                break;
            }
        }
        if tasks.len() < MIN_TASKS {
            return;
        }
        let mut reads: Vec<Option<Vec<u8>>> = (0..tasks.len()).map(|_| None).collect();
        let width = WIDTH.min(tasks.len());
        let per_thread = tasks.len().div_ceil(width);
        std::thread::scope(|scope| {
            let mut started = Vec::with_capacity(width);
            for (chunk, slots) in tasks.chunks(per_thread).zip(reads.chunks_mut(per_thread)) {
                started.push(scope.spawn(move || {
                    for (task, slot) in chunk.iter().zip(slots.iter_mut()) {
                        let (directory, name, _) = task;
                        let Ok(mut file) = file_path::open_known(directory, name) else { continue };
                        let mut buffer = Vec::with_capacity(4096);
                        if std::io::Read::read_to_end(&mut file, &mut buffer).is_ok() {
                            *slot = Some(buffer);
                        }
                    }
                }));
            }
            for handle in started {
                let _ = handle.join();
            }
        });
        for (task, bytes) in tasks.into_iter().zip(reads) {
            if let Some(bytes) = bytes {
                self.preload(task.2, bytes);
            }
        }
    }
    pub fn parent_handle(&self) -> Option<&cap_std::fs::Dir> {
        self.parent_dir.as_ref().map(|(_, directory)| directory)
    }
    /// The cached handle only when it belongs to `parent`: a clone that failed leaves the
    /// previous directory behind, and a reader that trusts it opens the wrong directory.
    pub fn parent_handle_for(&self, parent: &Path) -> Option<&cap_std::fs::Dir> {
        self.parent_dir
            .as_ref()
            .filter(|(cached, _)| cached == parent)
            .map(|(_, directory)| directory)
    }

    pub fn read(&mut self, path: &Path) -> Option<Vec<u8>> {
        if let Some(bytes) = self.preloaded.remove(path) {
            return Some(bytes);
        }
        let read = (|| -> Result<Option<Vec<u8>>> {
            let started = self.profile.start();
            let opened = self.open_file(path);
            self.profile.record("pathValidationAndOpen", started);
            let mut file = opened?;
            // The enumeration already reported the size, so the handle does not have to be
            // asked again for every file; only a read that arrived outside the walk pays it.
            let len = match self.known_regular {
                Some(len) => len,
                None => file.metadata()?.len(),
            };
            if len > MAX_FILE_BYTES as u64 {
                self.skip("oversized", true, true);
                return Ok(None);
            }
            let mut bytes = Vec::new();
            let mut chunk = [0; 64 * 1024];
            loop {
                if !self.running() {
                    return Ok(None);
                }
                let started = self.profile.start();
                let read = file.read(&mut chunk);
                self.profile.record("readIo", started);
                let count = read?;
                if count == 0 {
                    break;
                }
                self.bytes += count;
                if self.bytes > MAX_SCAN_BYTES {
                    self.skip_at("byte-limit", path, true);
                    self.stopped = Some(TruncatedBy::ScanBudget);
                    return Ok(None);
                }
                if bytes.len() + count > MAX_FILE_BYTES {
                    self.skip("oversized", true, true);
                    return Ok(None);
                }
                bytes.extend_from_slice(&chunk[..count]);
            }
            let started = self.profile.start();
            self.hash.update(Sha256::digest(&bytes));
            self.profile.record("contentHash", started);
            Ok(Some(bytes))
        })();
        match read {
            Ok(value) => value,
            Err(error) => {
                self.skip_error("read-error", &error.code, path, true);
                None
            }
        }
    }
    pub fn walk<F>(
        &mut self,
        root: &Path,
        patterns: &patterns::Patterns,
        request: &Request,
        mut each: F,
    ) -> Result<()>
    where
        F: FnMut(&Path, &EntryMeta, &mut Self) -> Result<()>,
    {
        self.source = SourceKind::Walk;
        self.in_walk = true;
        self.deny = Some(request.deny_index());
        let started = self.profile.start();
        let result = (|| {
            request.authorize_path(root)?;
            if !self.running() {
                return Ok(());
            }
            let target = file_path::checked(
                root.to_str()
                    .ok_or_else(|| Failure::new("INVALID_ARGUMENT", "Non-UTF8 path"))?,
            )?;
            let metadata = target.parent.symlink_metadata(&target.name)?;
            let meta = EntryMeta::from_cap(&metadata);
            self.stamp(root, &meta);
            if metadata.is_file() {
                self.scanned += 1;
                return each(root, &meta, self);
            }
            let directory = target.parent.open_dir_nofollow(&target.name)?;
            self.visit(root, root, directory, 0, patterns, request, &mut each)
        })();
        self.profile.record("walkTotal", started);
        // Release the cached directory handle: holding it would deny a rename or
        // delete of a scanned directory to every other process until this scan drops.
        self.in_walk = false;
        self.parent_dir = None;
        self.deny = None;
        result
    }

    /// Traversal through a data source, with the live walk as the fallback.
    ///
    /// The source is chosen once by the caller and consulted once here:
    /// `candidates::collect` asks for its state once and enumerates once. A
    /// source that is not ready, that fails, or whose candidates cannot be
    /// revalidated makes this method fall back to [`Scan::walk`], which is the
    /// only way to produce a complete answer in that situation. The returned
    /// [`SourceKind`] is what the caller must bind into the request's cursor.
    ///
    /// Both paths use the same accounting (`scanned`, `skipped`, `reasons`,
    /// `failed`, `entries`, `stopped`), the same pattern filter, the same
    /// `each` callback and therefore the same output. `NullSource` is the
    /// default for a build with no platform source: it is never ready, so this
    /// is exactly the walk.
    ///
    /// # Snapshot domain
    ///
    /// The two paths do not stamp the same snapshot: the walk stamps the root
    /// and every directory it visits, while the indexed path stamps only the
    /// revalidated candidate files. Snapshot ids therefore belong to one source
    /// domain, which `paging::Cursor` binds by kind; items and counters are
    /// comparable across paths only when both answers are complete.
    ///
    /// # Errors
    ///
    /// Returns the walk's error unchanged (authority, root, or an unreadable
    /// root directory); a falling-back source is never an error.
    pub fn walk_indexed<F>(
        &mut self,
        root: &Path,
        source: &dyn FsDataSource,
        patterns: &patterns::Patterns,
        request: &Request,
        mut each: F,
    ) -> Result<SourceKind>
    where
        F: FnMut(&Path, &EntryMeta, &mut Self) -> Result<()>,
    {
        // Authorization precedes enumeration: a source must never be asked for
        // candidates under a root the operator policy refuses. The walk fallback
        // re-authorizes on its own path, so both branches check before they
        // observe anything.
        request.authorize_path(root)?;
        let started = self.profile.start();
        let kind = if self.running() {
            // One decision per request: the source's own deadline is the scan's
            // remaining budget, so index work can never outlive the scan.
            let budget = EnumBudget::with_timeout(MAX_WALK_ENTRIES, MAX_DEPTH, self.remaining());
            match candidates::collect(root, request, source, budget) {
                Outcome::Ready(batch) => {
                    self.apply_batch(root, patterns, &batch, &mut each)?;
                    SourceKind::Index
                }
                Outcome::Fallback(_) => {
                    self.walk(root, patterns, request, each)?;
                    SourceKind::Walk
                }
            }
        } else {
            SourceKind::Walk
        };
        self.source = kind;
        self.profile.record("walkTotal", started);
        Ok(kind)
    }

    /// Applies a revalidated candidate batch with the walk's exact accounting.
    ///
    /// The batch carries only surviving files and explicit skips; directories
    /// were traversal state and never became items. Entries are replayed in
    /// component order, the order the walk visits them, so the `scanned` /
    /// `skipped` cut-off at `max_files` and the skip counts match the walk
    /// byte for byte.
    fn apply_batch<F>(
        &mut self,
        root: &Path,
        patterns: &patterns::Patterns,
        batch: &candidates::Batch,
        each: &mut F,
    ) -> Result<()>
    where
        F: FnMut(&Path, &EntryMeta, &mut Self) -> Result<()>,
    {
        // `walk_indexed` authorized `root` before the source was consulted; do
        // not re-check here, so the decision happens exactly once.
        self.entries += batch.entries;
        // A truncated (or oversized) source still lists the rows it has; only
        // after they are applied is the answer marked incomplete, exactly like
        // a walk that stops at its own budget.
        let truncated = batch.truncated || batch.entries > MAX_WALK_ENTRIES;
        let fresh_len = batch.fresh.len();
        let mut ordered: Vec<(&Path, usize)> = Vec::with_capacity(fresh_len + batch.skipped.len());
        for (index, fresh) in batch.fresh.iter().enumerate() {
            ordered.push((fresh.candidate.rel.as_path(), index));
        }
        for (index, skip) in batch.skipped.iter().enumerate() {
            ordered.push((skip.rel.as_path(), fresh_len + index));
        }
        ordered.sort_by(|left, right| left.0.cmp(right.0));
        for (_, slot) in ordered {
            if !self.running() {
                break;
            }
            if slot < fresh_len {
                let fresh = &batch.fresh[slot];
                if !fresh.candidate.is_file() {
                    continue;
                }
                if self.scanned >= self.max_files {
                    self.skip("file-limit", true, true);
                    self.stopped = Some(TruncatedBy::ScanBudget);
                    break;
                }
                self.scanned += 1;
                let started = self.profile.start();
                let matched = patterns.matches(root, &fresh.path);
                self.profile.record("globFilter", started);
                if !matched {
                    self.skip("pattern", true, false);
                    continue;
                }
                let meta = EntryMeta::from_cap(&fresh.metadata);
                self.stamp(&fresh.path, &meta);
                each(&fresh.path, &meta, self)?;
            } else {
                let skip = &batch.skipped[slot - fresh_len];
                self.skip(skip.reason.as_str(), skip.file, skip.gap());
            }
        }
        if truncated && self.stopped.is_none() {
            self.stopped = Some(TruncatedBy::ScanBudget);
        }
        Ok(())
    }
    // The walk context is fixed for the whole traversal; bundling these into a
    // struct would only move the same values through an extra indirection.
    #[allow(clippy::too_many_arguments)]
    fn visit<F>(
        &mut self,
        root: &Path,
        display: &Path,
        directory: cap_std::fs::Dir,
        depth: usize,
        patterns: &patterns::Patterns,
        request: &Request,
        each: &mut F,
    ) -> Result<()>
    where
        F: FnMut(&Path, &EntryMeta, &mut Self) -> Result<()>,
    {
        if !self.running() {
            return Ok(());
        }
        if depth > self.max_depth {
            self.skip_at("depth-limit", display, false);
            return Ok(());
        }
        let mut entries = match read_entries(&directory, display) {
            Ok(entries) => entries,
            Err(error) if depth == 0 => return Err(error),
            Err(error) => {
                self.skip_error("unreadable-directory", &error.code, display, false);
                return Ok(());
            }
        };
        let mut names = Vec::new();
        while let Some(entry) = entries.next_listed() {
            if !self.running() {
                break;
            }
            self.entries += 1;
            if self.entries > MAX_WALK_ENTRIES {
                self.skip_at("entry-limit", display, false);
                self.stopped = Some(TruncatedBy::ScanBudget);
                break;
            }
            match entry {
                Ok(listed) => names.push(listed),
                Err(error) if error.kind() == std::io::ErrorKind::InvalidData => {
                    self.skip_at("non-utf8-path", display, false)
                }
                Err(error) => self.skip_io("unreadable-entry", display, false, &error),
            }
        }
        #[cfg(windows)]
        if unc_display(display) {
            unchanged_directory(&directory, display)?;
        }
        // One volume query per directory: every entry the enumeration returns belongs to it.
        #[cfg(windows)]
        let serial = {
            use std::os::windows::io::AsRawHandle;
            dsh_ops_windows_metadata::directory_info::volume_serial(directory.as_raw_handle())
                .map(u64::from)
                .unwrap_or(0)
        };
        #[cfg(not(windows))]
        let serial = 0;
        // Publish this directory's handle before any entry is handed out, so a visitor that
        // wants to read ahead (a content search) can clone it without opening the chain again.
        if self.in_walk {
            if let Ok(clone) = directory.try_clone() {
                self.parent_dir = Some((display.to_path_buf(), clone));
            }
        }
        names.sort_by(|left, right| left.0.cmp(&right.0));
        if self.in_walk && self.read_ahead {
            self.read_ahead(&directory, display, &names, root, patterns, request);
        }
        for (name, listed) in names {
            if !self.running() {
                break;
            }
            let child = display.join(&name);
            // Reserved audit entries remain intentional exclusions, not scan gaps.
            if name.eq_ignore_ascii_case(ops_files::paths::STORE) {
                let file = match &listed {
                    Some(attributes) => !attributes.directory,
                    None => directory
                        .symlink_metadata(&name)
                        .is_ok_and(|metadata| metadata.is_file()),
                };
                self.skip("excluded", file, false);
                continue;
            }
            if file_path::validate_name(&name).is_err()
                || (request.windows_paths
                    && ops_protocol::windows_paths::validate_name(&name).is_err())
            {
                self.skip_at("invalid-path", &child, false);
                continue;
            }
            // Classify from what the enumeration already reported. A per-entry path query is
            // 27x the cost of the find step that produced the entry, so it happens only where
            // the entry becomes an item: the two metadata calls below used to run for every
            // name, including the ones this loop then skips.
            // The enumeration already reported size, times and the file id, so an entry it
            // described costs no handle query at all. Platforms whose enumeration reports
            // names only keep the previous two stats, through `entry_metadata`.
            let (meta, link) = match &listed {
                Some(attributes) => (
                    EntryMeta {
                        len: attributes.len,
                        mtime_ns: attributes.mtime_ns(),
                        dir: attributes.directory,
                        dev: serial,
                        ino: attributes.file_id,
                    },
                    attributes.reparse,
                ),
                None => {
                    let Some(metadata) = self.entry_metadata(&directory, &name, &child) else {
                        continue;
                    };
                    let started = self.profile.start();
                    let host = fs::symlink_metadata(&child);
                    self.profile.record("absoluteMetadata", started);
                    let host_link = host
                        .map(|host| {
                            #[cfg(windows)]
                            let reparse = host.file_attributes() & 0x400 != 0;
                            #[cfg(not(windows))]
                            let reparse = false;
                            host.file_type().is_symlink() || reparse
                        })
                        .unwrap_or(false);
                    let link = file_path::link(&metadata) || host_link;
                    (EntryMeta::from_cap(&metadata), link)
                }
            };
            let file = !meta.dir;
            let is_dir = meta.dir;
            let denied = match self.deny.as_ref() {
                Some(index) => request.denies_with(index, &child),
                None => request.denies_path(&child),
            };
            if denied {
                self.skip("credential", file, false);
                continue;
            }
            if link {
                self.skip("symlink", file, false);
                continue;
            }
            // A caller may opt into ordinary dot directories, but never into
            // the plugin's own sidecars: `internal` shields the update lock, so
            // no flag makes an `.dsh-ops-*` file observable here.
            if (dotdir(&child, root) && !self.include_hidden) || internal(&name) || reserved(&name)
            {
                self.skip("excluded", file, false);
                continue;
            }
            if file {
                if self.scanned >= self.max_files {
                    self.skip_at("file-limit", &child, true);
                    self.stopped = Some(TruncatedBy::ScanBudget);
                    break;
                }
                self.scanned += 1;
                let started = self.profile.start();
                let matched = patterns.matches(root, &child);
                self.profile.record("globFilter", started);
                if !matched {
                    self.skip("pattern", true, false);
                    continue;
                }
                self.stamp(&child, &meta);
                // The visitor may read this very entry; tell the read what the enumeration
                // already reported so it does not ask the handle for the same size.
                self.known_regular = listed.as_ref().map(|attributes| attributes.len);
                let visited = each(&child, &meta, self);
                self.known_regular = None;
                visited?;
            } else if is_dir {
                // Every positive entry starts with this literal segment and the matcher folds
                // ASCII case, so no file below another top-level directory can match. Files
                // still take the ordinary path-and-pattern accounting; only the descent is
                // skipped, which is where the walk budget was being spent.
                if depth == 0
                    && let Some(first) = patterns.first_component()
                    && !name.eq_ignore_ascii_case(first)
                {
                    self.skip("prefix", false, false);
                    continue;
                }
                self.stamp(&child, &meta);
                if self.include_directories && patterns.matches(root, &child) {
                    each(&child, &meta, self)?;
                }
                if self.include_directories && patterns.shallow() {
                    continue;
                }
                match directory.open_dir_nofollow(&name) {
                    Ok(next) => {
                        self.visit(root, &child, next, depth + 1, patterns, request, each)?
                    }
                    Err(error) => self.skip_io("unreadable-directory", &child, false, &error),
                }
            } else {
                self.skip("unsupported-entry", false, false);
            }
        }
        Ok(())
    }
}

impl Default for Scan {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
#[path = "scan_tests.rs"]
mod scan_tests;
