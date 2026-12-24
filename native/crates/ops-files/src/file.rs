//! Native file-operation capabilities. All paths are host-resolved absolute paths;
//! this module never invokes a shell and never follows links.
use crate::contract::{Failure, Request, Result};
use cap_fs_ext::{FollowSymlinks, OpenOptionsFollowExt};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::fs::{self};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

/// Shared bound for file reads and proposed write/replacement content.
pub const MAX_FILE_BYTES: u64 = 32 * 1024 * 1024;
/// Ceiling for the windowed reader: one pass for the revision, one for the lines.
pub const MAX_STREAM_BYTES: u64 = 512 * 1024 * 1024;
/// Ceiling for one worker response. The host collects worker stdout with
/// `maxBytes: 128 * 1024` and turns a lossy read into `OUTPUT_LIMIT` plus
/// `effectState: "unknown"`, so a response that overflows is reported to the model
/// as an operation whose effect cannot be known — for a pure read, that is both
/// false and useless. Staying under the host cap is what keeps a read honest.
/// The budget is spent on the *serialized* items rather than the payload, because
/// escaping is the multiplier: one NUL byte costs six as `\u0000`, which is how a
/// 32 MiB file once produced 200 MB of stdout.
pub const MAX_OUTPUT_BYTES: usize = 96 * 1024;
/// Non-item fields of the envelope, counted against the same ceiling.
const ENVELOPE_OVERHEAD: usize = 512;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct InspectArgs {
    path: String,
    #[serde(default = "one")]
    offset: usize,
    #[serde(default = "two_hundred")]
    limit: usize,
    #[serde(default = "utf8")]
    encoding: String,
    #[serde(default = "text")]
    view: String,
}
fn one() -> usize {
    1
}
fn two_hundred() -> usize {
    200
}
fn one_hundred() -> usize {
    100
}
fn utf8() -> String {
    "utf-8".into()
}
fn text() -> String {
    "text".into()
}

pub fn dispatch(request: &Request) -> Result<Value> {
    if let Some(raw) = request.args.get("path").and_then(Value::as_str) {
        request.authorize_path(Path::new(raw))?;
    }
    match request.tool.as_str() {
        "inspect_local_file" => inspect(request),
        "read_files" => many::read_files(request),
        "stat" | "diff" | "write_file" | "edit_file" | "copy" | "move" | "remove" => {
            single::run(request)
        }
        _ => Err(Failure::new("INVALID_ARGUMENT", "Unknown file capability")),
    }
    .map_err(|mut error| {
        error.message = format!("{}: {}", request.tool, error.message);
        error
    })
}

pub fn target(raw: &str, _allow_missing: bool) -> Result<PathBuf> {
    Ok(crate::file_path::checked(raw)?.display)
}
pub fn relative_display(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}
fn open_existing(path: &Path) -> Result<cap_std::fs::File> {
    let raw = path
        .to_str()
        .ok_or_else(|| Failure::new("INVALID_ARGUMENT", "Non-UTF8 path"))?;
    let target = crate::file_path::checked(raw).map_err(|mut error| {
        error.message = format!("read path validation: {}", error.message);
        error
    })?;
    crate::file_path::read_file(&target).map_err(|mut error| {
        error.message = format!("open: {}", error.message);
        error
    })
}

pub fn read_bytes(path: &Path) -> Result<Vec<u8>> {
    let mut file = open_existing(path)?;
    let mut bytes = Vec::new();
    std::io::Read::by_ref(&mut file)
        .take(MAX_FILE_BYTES + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_FILE_BYTES {
        let mut failure = Failure::new(
            "OUTPUT_LIMIT",
            "File exceeds the 32 MiB in-memory content budget for this operation",
        );
        // Every caller here holds the whole file: the multi-file reader, and the read before
        // a write. A smaller range does not help (the budget applies before the range), so
        // name the reader that does stream and do not imply the write can proceed.
        failure.next_action = "inspect_local_file reads a bounded window of this file without loading it; a write needs the file brought under the 32 MiB budget first.".into();
        return Err(failure);
    }
    Ok(bytes)
}

#[derive(Clone, Debug)]
pub(crate) struct FileFacts {
    pub revision: String,
    pub bytes: u64,
    pub line_count: Option<u64>,
}

/// Hash and count a file without retaining its contents. The small UTF-8 tail
/// carries only an incomplete code point between reads, never the file itself.
pub(crate) fn stream_facts(
    reader: &mut impl Read,
    mut sink: Option<&mut dyn Write>,
) -> Result<FileFacts> {
    let mut hash = Sha256::new();
    let mut bytes = 0u64;
    let mut newlines = 0u64;
    let mut last_byte = None;
    let mut valid_utf8 = true;
    let mut utf8_tail = Vec::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = reader.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        let chunk = &buffer[..read];
        hash.update(chunk);
        bytes += read as u64;
        newlines += chunk.iter().filter(|byte| **byte == b'\n').count() as u64;
        last_byte = chunk.last().copied();
        if let Some(writer) = sink.as_deref_mut() {
            writer.write_all(chunk)?;
        }
        if valid_utf8 {
            utf8_tail.extend_from_slice(chunk);
            match std::str::from_utf8(&utf8_tail) {
                Ok(_) => utf8_tail.clear(),
                Err(error) if error.error_len().is_some() => {
                    valid_utf8 = false;
                    utf8_tail.clear();
                }
                Err(error) => {
                    let valid = error.valid_up_to();
                    utf8_tail.drain(..valid);
                }
            }
        }
    }
    if !utf8_tail.is_empty() {
        valid_utf8 = false;
    }
    let line_count =
        valid_utf8.then(|| newlines + u64::from(bytes != 0 && last_byte != Some(b'\n')));
    Ok(FileFacts {
        revision: format!("{:x}", hash.finalize()),
        bytes,
        line_count,
    })
}

pub(crate) fn read_facts(path: &Path) -> Result<FileFacts> {
    stream_facts(&mut open_existing(path)?, None)
}
#[path = "file_many.rs"]
mod many;
#[path = "file_output.rs"]
mod output;
#[path = "file_prefetch.rs"]
mod prefetch;

/// Reserve space for metadata added by search callers after this shared builder.
pub fn result(
    request: &Request,
    items: Vec<Value>,
    total: usize,
    offset: usize,
    next_base: usize,
    matched: usize,
    truncated: bool,
) -> Value {
    output::bounded(
        items,
        total,
        offset,
        next_base,
        matched,
        truncated,
        json!({}),
        MAX_OUTPUT_BYTES - ENVELOPE_OVERHEAD,
        request.output_sink.as_deref().map(|sink| (sink, false)),
    )
}

fn inspect(request: &Request) -> Result<Value> {
    let args: InspectArgs = serde_json::from_value(request.args.clone())?;
    inspect_args(
        args,
        request.page_budget(),
        false,
        request.output_sink.as_deref().map(|sink| (sink, false)),
    )
}
fn inspect_args(
    args: InspectArgs,
    budget: usize,
    include_path: bool,
    capture: Option<(&ops_protocol::capture::OutputSink, bool)>,
) -> Result<Value> {
    if args.limit == 0 || args.limit > 10_000 {
        return Err(Failure::new("INVALID_ARGUMENT", "inspect limit is 1-10000"));
    }
    if !args.encoding.eq_ignore_ascii_case("utf-8") {
        return Err(Failure::new(
            "INVALID_ARGUMENT",
            "Invalid argument `encoding`: text inspection supports UTF-8 only",
        ));
    }
    if args.view == "hex" {
        return inspect_hex(args, include_path);
    }
    if args.view != "text" {
        return Err(Failure::new("INVALID_ARGUMENT", "view must be text or hex"));
    }
    // Decide by size before reading: a log too large for memory is streamed, never loaded.
    let path = target(&args.path, false)?;
    if !path.is_file() {
        return Err(Failure::new(
            "INVALID_ARGUMENT",
            "path is a directory; choose a file, or list directory entries with the shell",
        ));
    }
    let size = std::fs::metadata(&path)?.len();
    if size > MAX_FILE_BYTES {
        if size > MAX_STREAM_BYTES {
            return Err(Failure::new(
                "OUTPUT_LIMIT",
                "file exceeds the 512 MiB windowed-read budget",
            ));
        }
        return inspect_large(path, args, budget, include_path, capture);
    }
    let bytes = read_bytes(&path)?;
    inspect_prepared(args, PreparedInspection { path, bytes }, budget, include_path, capture)
}

fn inspect_hex(args: InspectArgs, include_path: bool) -> Result<Value> {
    let path = target(&args.path, false)?;
    if !path.is_file() {
        return Err(Failure::new(
            "INVALID_ARGUMENT",
            "path is a directory; choose a file, or list directory entries with the shell",
        ));
    }
    let mut file = open_existing(&path)?;
    // Revision and lineCount remain whole-file facts, but are streamed. Only the
    // requested hex window is retained, regardless of the file's total size.
    let facts = stream_facts(&mut file, None)?;
    let total = facts.bytes;
    let start = (args.offset.saturating_sub(1).saturating_mul(16) as u64).min(total);
    let length = (args.limit.min(1900) * 16) as u64;
    file.seek(SeekFrom::Start(start))?;
    let mut window = Vec::with_capacity(length.min(total - start) as usize);
    std::io::Read::by_ref(&mut file)
        .take(length.min(total - start))
        .read_to_end(&mut window)?;
    let end = start + window.len() as u64;
    let text = window
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<Vec<_>>()
        .join(" ");
    // The window ends early for one of two knowable reasons: the caller's row limit, or the
    // 1900-row cap this one answer may carry. Saying which one keeps `truncatedBy` useful - a
    // pager told `row-limit` raises its limit, one told `output-budget` narrows the range.
    // Only a cut window has a cause to name. A complete one keeps the payload it always had:
    // `native/ranges.js` reads the field's presence as "this was cut" and would refuse a complete
    // read the compact renderer it is entitled to.
    let truncated_by = if args.limit > 1900 {
        "output-budget"
    } else {
        "row-limit"
    };
    // A window that read no bytes is an empty answer, not a row at an offset holding
    // nothing. The text view already reports no items past its last line; emitting one
    // here makes the renderer print a blank row for a byte that does not exist.
    let matched = if window.is_empty() { 0 } else { 1 };
    let items = if window.is_empty() {
        json!([])
    } else {
        json!([{"path":path,"view":"hex","offset":start,"text":text}])
    };
    // `status` is read before `complete`: a window cut by the byte cap or the row limit is not a
    // finished read. Both fields come from that one fact.
    let mut value = json!({"status":ops_protocol::status_of(end == total),
        "phase":"verify","changed":0,"matched":matched,"skipped":start,"failed":0,"complete":end == total,"truncated":end < total,"nextOffset":end.div_ceil(16)+1,"omitted":total.saturating_sub(end),"bytesTotal":total,"revision":facts.revision,"bytes":facts.bytes,"lineCount":facts.line_count,"items":items});
    if end < total {
        value["truncatedBy"] = json!(truncated_by);
    }
    if include_path {
        value["path"] = json!(path);
    }
    Ok(value)
}
struct PreparedInspection {
    path: PathBuf,
    bytes: Vec<u8>,
}
fn load_inspection(raw: &str) -> Result<PreparedInspection> {
    let path = target(raw, false)?;
    if !path.is_file() {
        return Err(Failure::new(
            "INVALID_ARGUMENT",
            "path is a directory; choose a file, or list directory entries with the shell",
        ));
    }
    let bytes = read_bytes(&path)?;
    Ok(PreparedInspection { path, bytes })
}
/// Windows text is frequently UTF-16 with a BOM. Decode only what a BOM proves: guessing an
/// encoding would turn an arbitrary binary stream into plausible-looking garbage.
fn decode_text(bytes: &[u8]) -> Result<(String, bool)> {
    let (raw, little) = if bytes.starts_with(&[0xFF, 0xFE]) {
        (&bytes[2..], true)
    } else if bytes.starts_with(&[0xFE, 0xFF]) {
        (&bytes[2..], false)
    } else {
        return String::from_utf8(bytes.to_vec())
            .map(|text| (text, false))
            .map_err(|_| Failure::new("ERR_INVALID_ENCODING", "File is not valid UTF-8"));
    };
    if raw.len() % 2 != 0 {
        return Err(Failure::new("ERR_INVALID_ENCODING", "UTF-16 text has an odd byte length"));
    }
    let units = raw.chunks_exact(2).map(|pair| {
        if little {
            u16::from_le_bytes([pair[0], pair[1]])
        } else {
            u16::from_be_bytes([pair[0], pair[1]])
        }
    });
    let mut text = String::with_capacity(raw.len() / 2);
    for unit in char::decode_utf16(units) {
        text.push(unit.map_err(|_| Failure::new("ERR_INVALID_ENCODING", "UTF-16 text has an unpaired surrogate"))?);
    }
    Ok((text, true))
}
/// A file too large to hold in memory, read as a window: the whole file is streamed once for the
/// revision and line count, then once more for the requested lines. Memory stays flat, so a log of
/// any size is readable as long as the budget allows the scan.
/// Name what cut a text window: the caller's row limit, or the output budget.
///
/// Both are countable here - a window that returned exactly the rows it was asked for was cut by
/// that request, anything shorter was cut by the budget. A complete answer keeps the exact
/// payload it always had, because there is nothing to name.
fn annotate_cut(value: &mut Value, returned: usize, wanted: usize) {
    // Text pages report the fact as `complete: false` (a page ends where the caller asked it to),
    // while a budget stop also leaves the page short. Both are "there is more", so the cause is
    // whichever of the two bound the page.
    if value["complete"] == json!(false) {
        value["truncatedBy"] = json!(if returned == wanted {
            "row-limit"
        } else {
            "output-budget"
        });
    }
}

fn inspect_large(
    path: PathBuf,
    args: InspectArgs,
    budget: usize,
    include_path: bool,
    capture: Option<(&ops_protocol::capture::OutputSink, bool)>,
) -> Result<Value> {
    let mut file = open_existing(&path)?;
    let facts = stream_facts(&mut file, None)?;
    let total = facts.line_count.unwrap_or(0) as usize;
    file.seek(SeekFrom::Start(0))?;
    let mut reader = std::io::BufReader::new(file);
    let mut lines = Vec::new();
    let mut buffer = String::new();
    let mut number = 0usize;
    while lines.len() < args.limit {
        buffer.clear();
        let read = std::io::BufRead::read_line(&mut reader, &mut buffer)
            .map_err(|_| Failure::new("ERR_INVALID_ENCODING", "File is not valid UTF-8"))?;
        if read == 0 {
            break;
        }
        number += 1;
        if number < args.offset {
            continue;
        }
        let text = buffer.trim_end_matches(['\n', '\r']);
        lines.push(json!({"path":path,"line":number,"text":text}));
    }
    let mut facts_value = json!({"revision":facts.revision,"bytes":facts.bytes,"lineCount":facts.line_count});
    if include_path {
        facts_value["path"] = json!(path);
    }
    let returned = lines.len();
    let mut value = output::bounded(
        lines,
        total,
        args.offset.saturating_sub(1),
        args.offset.max(1),
        total,
        false,
        facts_value,
        budget,
        capture,
    );
    annotate_cut(&mut value, returned, args.limit);
    Ok(value)
}
fn inspect_prepared(
    args: InspectArgs,
    prepared: PreparedInspection,
    budget: usize,
    include_path: bool,
    capture: Option<(&ops_protocol::capture::OutputSink, bool)>,
) -> Result<Value> {
    let PreparedInspection { path, bytes } = prepared;
    let mut facts = content_facts(&bytes);
    if include_path {
        facts["path"] = json!(path);
    }
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err(Failure::new(
            "OUTPUT_LIMIT",
            "file exceeds the 32 MiB in-memory content budget for text inspection",
        ));
    }
    let (text, utf16) = decode_text(&bytes)?;
    if utf16 {
        // content_facts counted LF bytes, and a UTF-16 line break is two bytes wide.
        facts["lineCount"] = json!(text.lines().count());
    }
    // str::lines splits physical LF/CRLF, never bare CR or Unicode separators.
    // Empty files have zero lines; a final LF does not create a phantom line.
    let lines: Vec<_> = text
        .lines()
        .enumerate()
        .skip(args.offset.saturating_sub(1))
        .take(args.limit)
        .map(|(i, line)| json!({"path":path,"line":i+1,"text":line}))
        .collect();
    let returned = lines.len();
    // `offset` is a 1-based line number, but 0 is legacy for "first line": offset=0 and offset=1
    // both start at line 1 and must both resume at line 2. The base is the skipped line count plus
    // one, matching the hex path's `end.div_ceil(16) + 1` (#1045).
    let mut value = output::bounded(
        lines,
        text.lines().count(),
        args.offset.saturating_sub(1),
        args.offset.max(1),
        text.lines().count(),
        false,
        facts,
        budget,
        capture,
    );
    if output::size(&value) + 1 > budget && capture.is_none() {
        return Err(Failure::new(
            "OUTPUT_LIMIT",
            "File metadata exceeds the remaining output budget",
        ));
    }
    annotate_cut(&mut value, returned, args.limit);
    Ok(value)
}
/// A POSIX ACL is exposed as this attribute, so preserving ACLs needs no libacl.
#[cfg(unix)]
const ACL_XATTR: &str = "system.posix_acl_access";

/// What the file being replaced carried, captured before its replacement exists.
///
/// `atomic_write` publishes a *new* inode, and a new inode arrives with none of
/// the old one's metadata: the mode, the owner, the POSIX ACL and every extended
/// attribute belong to the file that is about to be unlinked. So a `0600` `.env`
/// came back world-readable, a `0755` script lost its execute bit and an ACL was
/// dropped outright — the replacement was more permissive than what it replaced,
/// which is the one direction a file tool must never drift in silently.
///
/// Capture and restore are judged separately. A *capture* that cannot be completed
/// — the attribute list, the ACL, or any single value — aborts the call before
/// anything is published: a value that was never read cannot be put back, so the
/// tool would be guessing at what it is about to destroy. Only a *restore* failure
/// is downgraded to a warning, and only for the attributes listed as best-effort
/// below.
///
/// Policy, by severity:
///
/// - The mode is **not optional**. If it cannot be reapplied the call fails and
///   nothing is published; guessing at permissions widens access.
/// - A POSIX ACL is not optional either. A file that had one and comes back
///   without it has lost entries, and losing a *deny* entry is a widening change.
/// - On restore, the owner and the remaining extended attributes are best-effort
///   and are reported in `metadataWarnings`; they cannot be used as a substitute
///   for the two above, and a caller can act on a warning in a way it cannot act on
///   a silent change.
#[cfg(unix)]
struct PreservedMetadata {
    mode: u32,
    uid: u32,
    gid: u32,
    acl: Option<Vec<u8>>,
    xattrs: Vec<(String, Vec<u8>)>,
}

/// Read one extended attribute, or `None` when it is absent or unsupported.
#[cfg(unix)]
fn get_xattr(fd: &impl rustix::fd::AsFd, name: &str) -> Result<Option<Vec<u8>>> {
    let mut probe: [u8; 0] = [];
    match rustix::fs::fgetxattr(fd, name, &mut probe[..]) {
        Ok(size) => {
            let mut buffer = vec![0u8; size];
            let written = rustix::fs::fgetxattr(fd, name, &mut buffer[..]).map_err(|error| {
                Failure::new(
                    "ACCESS_DENIED",
                    format!("Read extended attribute {name}: {error}"),
                )
            })?;
            buffer.truncate(written);
            Ok(Some(buffer))
        }
        Err(error)
            if matches!(error, rustix::io::Errno::NODATA | rustix::io::Errno::NOTSUP)
                || (cfg!(target_os = "macos")
                    && error == rustix::io::Errno::from_raw_os_error(93)) =>
        {
            Ok(None)
        }
        Err(error) => Err(Failure::new(
            "ACCESS_DENIED",
            format!("Read extended attribute {name}: {error}"),
        )),
    }
}

/// Every attribute name on the file. An empty list is not an error: a filesystem
/// that carries none answers `ENOTSUP`.
#[cfg(unix)]
fn list_xattrs(fd: &impl rustix::fd::AsFd) -> Result<Vec<String>> {
    let mut probe: [u8; 0] = [];
    let size = match rustix::fs::flistxattr(fd, &mut probe[..]) {
        Ok(size) => size,
        Err(error) if error == rustix::io::Errno::NOTSUP => return Ok(Vec::new()),
        Err(error) => {
            return Err(Failure::new(
                "ACCESS_DENIED",
                format!("List extended attributes: {error}"),
            ));
        }
    };
    let mut buffer = vec![0u8; size];
    let written = rustix::fs::flistxattr(fd, &mut buffer[..]).map_err(|error| {
        Failure::new(
            "ACCESS_DENIED",
            format!("List extended attributes: {error}"),
        )
    })?;
    buffer.truncate(written);
    Ok(buffer
        .split(|byte| *byte == 0)
        .filter(|name| !name.is_empty())
        .map(|name| String::from_utf8_lossy(name).into_owned())
        .collect())
}

#[cfg(unix)]
impl PreservedMetadata {
    fn of(target: &crate::file_path::Target) -> Result<Self> {
        let file = crate::file_path::read_file(target)?;
        let stat = rustix::fs::fstat(&file).map_err(|error| {
            Failure::new(
                "ACCESS_DENIED",
                format!("Stat {}: {error}", target.display.display()),
            )
        })?;
        let mut xattrs = Vec::new();
        for name in list_xattrs(&file)? {
            if name == ACL_XATTR {
                continue;
            }
            if let Some(value) = get_xattr(&file, &name)? {
                xattrs.push((name, value))
            }
        }
        Ok(Self {
            mode: stat.st_mode as u32,
            uid: stat.st_uid as u32,
            gid: stat.st_gid as u32,
            acl: get_xattr(&file, ACL_XATTR)?,
            xattrs,
        })
    }
    /// Reapply onto the replacement. `Err` forbids publication; `Ok` may still
    /// carry warnings for whatever could not be restored.
    fn restore(&self, file: &cap_std::fs::File) -> Result<(Value, Vec<String>)> {
        let mut warnings = Vec::new();
        let current = rustix::fs::fstat(file)
            .map_err(|error| Failure::new("ACCESS_DENIED", format!("Stat replacement: {error}")))?;
        let owner = if (self.uid, self.gid) == (current.st_uid as u32, current.st_gid as u32) {
            true
        } else {
            match rustix::fs::fchown(
                file,
                Some(rustix::process::Uid::from_raw(self.uid)),
                Some(rustix::process::Gid::from_raw(self.gid)),
            ) {
                Ok(()) => true,
                Err(error) => {
                    warnings.push(format!("owner {}:{} was not restored ({error}); the replacement is owned by the current user", self.uid, self.gid));
                    false
                }
            }
        };
        // Extended attributes go on before the final mode, while the replacement is
        // still writable. A read-only mode such as `0400` denies `setxattr` outright,
        // so restoring them afterwards reported every captured attribute — including
        // the `com.apple.provenance` macOS gives every new file — as unrestored.
        let mut restored = Vec::new();
        for (name, value) in &self.xattrs {
            match rustix::fs::fsetxattr(file, name.as_str(), value, rustix::fs::XattrFlags::empty())
            {
                Ok(()) => restored.push(name.clone()),
                Err(error) => warnings.push(format!(
                    "extended attribute {name} was not restored ({error})"
                )),
            }
        }
        // The mode goes on after the owner, because a successful `chown` clears
        // setuid and setgid. This one is fatal if it fails.
        rustix::fs::fchmod(
            file,
            rustix::fs::Mode::from_bits_truncate((self.mode & 0o7777) as _),
        )
        .map_err(|error| {
            Failure::new(
                "ACCESS_DENIED",
                format!(
                    "Mode {:04o} could not be preserved ({error}); nothing was published",
                    self.mode & 0o7777
                ),
            )
        })?;
        // The ACL goes on after the mode, because `chmod` rewrites an ACL's mask
        // entry; applying the captured attribute last reproduces the original pair.
        let acl = match &self.acl {
            Some(acl) => {
                rustix::fs::fsetxattr(file, ACL_XATTR, acl, rustix::fs::XattrFlags::empty())
                    .map_err(|error| {
                        Failure::new(
                            "ACCESS_DENIED",
                            format!(
                                "POSIX ACL could not be preserved ({error}); nothing was published"
                            ),
                        )
                    })?;
                true
            }
            None => {
                // A new inode can inherit a parent's default ACL even when the old
                // inode had no access ACL. Do not publish those inherited grants.
                #[cfg(target_os = "linux")]
                match rustix::fs::fremovexattr(file, ACL_XATTR) {
                    Ok(()) => (),
                    Err(rustix::io::Errno::NODATA | rustix::io::Errno::NOTSUP) => (),
                    Err(error) => {
                        return Err(Failure::new(
                            "ACCESS_DENIED",
                            format!(
                                "Inherited POSIX ACL could not be cleared ({error}); nothing was published"
                            ),
                        ));
                    }
                }
                false
            }
        };
        let omitted = restored.len().saturating_sub(16);
        restored.truncate(16);
        let omitted_warnings = warnings.len().saturating_sub(16);
        warnings.truncate(16);
        if omitted_warnings > 0 {
            warnings.push(format!(
                "{omitted_warnings} additional metadata warnings omitted"
            ));
        }
        Ok((
            json!({"mode": format!("{:04o}", self.mode & 0o7777), "owner": owner, "acl": acl, "xattrs": restored, "xattrsOmitted": omitted}),
            warnings,
        ))
    }
}

/// Lock the update sidecar for this target's name before reading the target.
///
/// Target-inode locks are insufficient across atomic rename: a waiter can retain
/// the old inode while the path already names a new one. Cooperating writers all
/// lock one stable sidecar per target *name* beside the target and hold it until
/// publication and directory sync; the guard removes the sidecar when it drops.
/// Non-cooperating writers remain outside this advisory serialization contract.
///
/// The lock is taken *before* the target is read, so a refusal decided from the
/// bytes (a stale `expectedRevision`, an edit conflict, a missing target) happens
/// under the lock. Nothing is left behind by any of those paths: the guard in
/// [`UpdateLock`] removes the sidecar it locked on release, and its identity
/// check keeps a name that a finishing holder already replaced.
///
/// The sidecar stays invisible to every selection tool. The name starts with `.`,
/// and the walker drops any path with a hidden component (`hidden`) before a glob
/// can match it, so `ops_glob`, `ops_grep` and a directory-wide `ops_replace`
/// never return, count or rewrite one; `ops_batch` resolves its operations from
/// the request, never from a walk.
pub fn lock_for_update(file: &Path) -> Result<UpdateLock> {
    let raw = file
        .to_str()
        .ok_or_else(|| Failure::new("INVALID_ARGUMENT", "Non-UTF8 path"))?;
    let checked = crate::file_path::checked_leaf(raw, true)?;
    // The lock inode must survive replacement of the target inode, so it is a
    // sidecar next to it, keyed by the target's name and not by its bytes.
    let key = format!(
        "{:x}",
        Sha256::digest(checked.name.to_lowercase().as_bytes())
    );
    UpdateLock::acquire(
        &checked.parent,
        &format!(".dsh-ops-update-{key}.lock"),
        "another writer is updating this path; nothing was changed, retry",
    )
}
pub fn lock_and_read_for_update(file: &Path) -> Result<(UpdateLock, Vec<u8>)> {
    let lock = lock_for_update(file)?;
    let bytes = read_bytes(file)?;
    Ok((lock, bytes))
}
/// How long a staging sibling must exist before it counts as debris. Well past any real
/// write, so a sweep cannot unlink a live writer's staging file.
const DEBRIS_MIN_AGE: std::time::Duration = std::time::Duration::from_secs(600);
/// Remove `.<name>.dsh-ops-<uuid>` leftovers from earlier writers that were killed
/// before they could publish.
///
/// A `SIGKILL` cannot run a cleanup path, so the debris cannot be prevented at the
/// point it is created. The next writer of the same file is the only place it can
/// be bounded, and it is a safe place: the caller holds the update lock, so no live
/// writer is using any of *this* file's names. Best-effort — a leftover that cannot
/// be removed must not fail the write that is about to happen.
///
/// A leftover is identified by the whole shape this writer creates, not by its
/// prefix: the tail must parse as the v4 UUID `atomic_write` generates. The prefix
/// rule deleted files that merely began the same way — an operator's
/// `.notes.txt.dsh-ops-personal-backup`, and, for a target named `foo`, the live
/// temporary file of a *different* target (`foo.dsh-ops-bar`), whose writer holds a
/// lock on that other file and not on this one. Reported by @Haoming9527 in review
/// of #81.
pub(crate) fn sweep_debris(parent: &cap_std::fs::Dir, name: &str) {
    let prefix = format!(".{name}.dsh-ops-");
    let now = cap_std::time::SystemTime::from_std(std::time::SystemTime::now());
    if let Ok(entries) = parent.entries() {
        for entry in entries.flatten() {
            if let Ok(leftover) = entry.file_name().into_string() {
                let own = leftover
                    .strip_prefix(&prefix)
                    .and_then(|tail| uuid::Uuid::parse_str(tail).ok())
                    .is_some_and(|parsed| parsed.get_version_num() == 4);
                if !own {
                    continue;
                }
                // A live writer holds its staging file for seconds. Removing only debris
                // older than this keeps the sweep from unlinking a concurrent writer's
                // staging file on a platform that allows it; a killed writer is hours or
                // days old and is what this exists for.
                let stale = parent
                    .metadata(&leftover)
                    .ok()
                    .and_then(|metadata| metadata.modified().ok())
                    .and_then(|at| now.duration_since(at).ok())
                    .is_some_and(|age| age >= DEBRIS_MIN_AGE);
                if stale {
                    let _ = parent.remove_file(&leftover);
                }
            }
        }
    }
}
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<Option<(Value, Vec<String>)>> {
    let raw = path
        .to_str()
        .ok_or_else(|| Failure::new("INVALID_ARGUMENT", "Non-UTF8 path"))?;
    let checked = crate::file_path::checked(raw)?;
    // Capture what the file carries before creating its replacement: publication is
    // a rename, so the new inode arrives with none of it.
    #[cfg(unix)]
    let preserved = PreservedMetadata::of(&checked)?;
    #[cfg(windows)]
    let preserved = publication::Preserved::capture(&checked, true)?;
    #[cfg(target_os = "macos")]
    dsh_ops_darwin_metadata::require_no_extended_acl(
        &crate::file_path::read_file(&checked)?.into_std(),
    )
    .map_err(|error| Failure::new("METADATA_UNSUPPORTED", error))?;
    let parent = &checked.parent;
    let name = &checked.name;
    sweep_debris(parent, name);
    let temporary = format!(".{name}.dsh-ops-{}", uuid::Uuid::new_v4());
    let mut file = publication::create_sibling(parent, &temporary, Some(&checked))?;
    // Keep content private until final metadata is restored. Creation mode also
    // masks inherited ACL grants; never write sensitive bytes to a default 0666 inode.
    let prepared = (|| -> Result<Option<(Value, Vec<String>)>> {
        file.write_all(bytes)?;
        #[cfg(any(unix, windows))]
        let report = Some(preserved.restore(&file)?);
        // Both bytes and restored mode/owner/ACL/xattrs must be durable before rename.
        file.sync_all()?;
        Ok(report)
    })();
    let report = match prepared {
        Ok(report) => report,
        Err(failure) => {
            publication::discard_sibling(parent, &temporary, file)?;
            return Err(failure);
        }
    };
    if let Err(failure) = parent
        .symlink_metadata(name)
        .map_err(Failure::from)
        .and_then(|metadata| crate::file_path::regular(&metadata, false))
    {
        publication::discard_sibling(parent, &temporary, file)?;
        return Err(failure);
    }
    // Publication stays handle-relative and does not traverse links.
    let publish = parent.rename(&temporary, parent, name);
    if let Err(error) = publish {
        publication::discard_sibling(parent, &temporary, file)?;
        return Err(Failure::new(
            "ACCESS_DENIED",
            format!("Atomic replacement publish: {error}"),
        ));
    }
    drop(file);
    #[cfg(windows)]
    preserved.verify(parent, name)?;
    #[cfg(unix)]
    if let Err(error) = crate::sync_directory(parent) {
        // The rename already happened, so the file *is* replaced. Reporting the
        // default `effect_state: "none"` here would tell the caller that nothing
        // changed, which is the one answer a caller must never get wrong: it would
        // invite a repeat of a write that has already been applied.
        let mut failure = Failure::new(
            "SYNC_FAILED",
            format!(
                "Atomic replacement published, but the directory entry could not be synced: {}",
                error.message
            ),
        );
        failure.phase = "publish".into();
        failure.effect_state = "applied".into();
        failure.next_action = "The replacement is already published; do not repeat it. Verify the file if durability matters.".into();
        return Err(failure);
    }
    Ok(report)
}

#[path = "file_publication.rs"]
mod publication;

#[path = "file_update_lock.rs"]
mod update_lock;
pub use update_lock::UpdateLock;

#[path = "file_single.rs"]
mod single;
use single::content_facts;

pub use publication::{authorize_write, check_revision};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn streaming_facts_match_whole_content_across_utf8_boundaries() {
        let mut bytes = vec![b'a'; 65_535];
        bytes.extend_from_slice("α\r\nβ".as_bytes());
        bytes.extend_from_slice(b"\nlast");
        let facts = stream_facts(&mut &bytes[..], None).unwrap();
        assert_eq!(facts.revision, format!("{:x}", Sha256::digest(&bytes)));
        assert_eq!(facts.bytes, bytes.len() as u64);
        assert_eq!(
            facts.line_count.map(|count| count as usize),
            std::str::from_utf8(&bytes)
                .ok()
                .map(|text| text.lines().count())
        );
        for bytes in [
            &b""[..],
            &b"\n"[..],
            &b"one\n"[..],
            &b"one"[..],
            &b"\xff"[..],
        ] {
            let facts = stream_facts(&mut &bytes[..], None).unwrap();
            assert_eq!(facts.bytes, bytes.len() as u64);
            assert_eq!(
                facts.line_count.map(|count| count as usize),
                std::str::from_utf8(bytes)
                    .ok()
                    .map(|text| text.lines().count())
            );
        }
    }

    #[test]
    fn unsupported_inspect_encoding_names_the_argument() {
        let error = inspect_args(
            InspectArgs {
                path: "not-read".into(),
                offset: 1,
                limit: 1,
                encoding: "utf-16".into(),
                view: "text".into(),
            },
            MAX_OUTPUT_BYTES,
            false,
            None,
        )
        .unwrap_err();
        assert_eq!(error.code, "INVALID_ARGUMENT");
        assert!(error.message.contains("`encoding`"));
        assert!(!error.next_action.contains("view=hex"));
    }

    #[test]
    fn hex_reads_a_bounded_window_beyond_the_content_budget() {
        let root = std::fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("dsh-ops-large-hex-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let path = root.join("large.bin");
        let length = MAX_FILE_BYTES + 17;
        std::fs::File::create(&path)
            .unwrap()
            .set_len(length)
            .unwrap();
        let error = read_bytes(&path).unwrap_err();
        assert_eq!(error.code, "OUTPUT_LIMIT");
        assert!(error.message.contains("32 MiB in-memory content budget"));
        assert!(error.next_action.contains("inspect_local_file"), "{}", error.next_action);

        let offset = (MAX_FILE_BYTES / 16 + 1) as usize;
        let value = inspect_args(
            InspectArgs {
                path: path.to_string_lossy().into_owned(),
                offset,
                limit: 2,
                encoding: utf8(),
                view: "hex".into(),
            },
            MAX_OUTPUT_BYTES,
            false,
            None,
        )
        .unwrap();
        assert_eq!(value["bytesTotal"], json!(length));
        assert_eq!(value["items"][0]["offset"], json!(MAX_FILE_BYTES));
        assert_eq!(value["items"][0]["text"], json!(vec!["00"; 17].join(" ")));
        assert_eq!(value["complete"], json!(true));
        assert_eq!(value["omitted"], json!(0));
        assert!(value.get("truncatedBy").is_none(), "a complete window names no cause: {value}");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn hex_past_the_last_row_returns_no_item() {
        let root = std::fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("dsh-ops-hex-past-eof-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let path = root.join("sixteen.bin");
        std::fs::File::create(&path).unwrap().set_len(16).unwrap();
        let read = |offset: usize| {
            inspect_args(
                InspectArgs {
                    path: path.to_string_lossy().into_owned(),
                    offset,
                    limit: 1,
                    encoding: utf8(),
                    view: "hex".into(),
                },
                MAX_OUTPUT_BYTES,
                false,
                None,
            )
            .unwrap()
        };
        let last_row = read(1);
        assert_eq!(last_row["items"].as_array().unwrap().len(), 1);
        assert_eq!(last_row["items"][0]["offset"], json!(0));
        // Row 2 starts past the only row this file has: the answer carries no row at all,
        // and asking further out must not invent one either.
        for offset in [2, 3, 40] {
            let past = read(offset);
            assert_eq!(past["items"].as_array().unwrap().len(), 0, "offset {offset}");
            assert_eq!(past["matched"], json!(0), "offset {offset}");
            assert_eq!(past["complete"], json!(true), "offset {offset}");
        }
        let empty = root.join("empty.bin");
        std::fs::File::create(&empty).unwrap();
        let blank = inspect_args(
            InspectArgs {
                path: empty.to_string_lossy().into_owned(),
                offset: 1,
                limit: 1,
                encoding: utf8(),
                view: "hex".into(),
            },
            MAX_OUTPUT_BYTES,
            false,
            None,
        )
        .unwrap();
        assert_eq!(blank["items"].as_array().unwrap().len(), 0);
        assert_eq!(blank["matched"], json!(0));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn hex_names_the_row_limit_that_cut_it_and_the_cap_that_cut_it() {
        let root = std::fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("dsh-ops-hex-cause-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let path = root.join("window.bin");
        std::fs::File::create(&path)
            .unwrap()
            .set_len(40_000)
            .unwrap();
        let read = |limit: usize| {
            inspect_args(
                InspectArgs {
                    path: path.to_string_lossy().into_owned(),
                    offset: 1,
                    limit,
                    encoding: utf8(),
                    view: "hex".into(),
                },
                MAX_OUTPUT_BYTES,
                false,
                None,
            )
            .unwrap()
        };
        // The caller asked for fewer rows than the file has: the limit is the cause.
        let limited = read(5);
        assert_eq!(limited["truncated"], json!(true));
        assert_eq!(limited["truncatedBy"], json!("row-limit"));
        // Half the file fits in the 1900-row cap way; a larger limit meets the cap, not its own value.
        let capped = read(5_000);
        assert_eq!(capped["truncated"], json!(true));
        assert_eq!(capped["truncatedBy"], json!("output-budget"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn text_names_the_row_limit_that_cut_it_and_stays_quiet_when_complete() {
        let root = std::fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("dsh-ops-text-cause-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let path = root.join("lines.txt");
        let body: String = (1..=10).map(|i| format!("line {i}\n")).collect();
        std::fs::write(&path, body).unwrap();
        let read = |limit: usize| {
            inspect_args(
                InspectArgs {
                    path: path.to_string_lossy().into_owned(),
                    offset: 1,
                    limit,
                    encoding: utf8(),
                    view: "text".into(),
                },
                MAX_OUTPUT_BYTES,
                false,
                None,
            )
            .unwrap()
        };
        let cut = read(3);
        assert_eq!(cut["items"].as_array().unwrap().len(), 3);
        assert_eq!(cut["complete"], json!(false));
        assert_eq!(cut["truncatedBy"], json!("row-limit"));
        // A complete read has nothing to name, and its payload stays exactly as it was.
        let whole = read(100);
        assert_eq!(whole["complete"], json!(true));
        assert!(whole.get("truncatedBy").is_none(), "no cause on a complete read: {whole}");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn legacy_zero_offset_pages_the_same_in_a_streamed_window() {
        // #1045 的另一支：文件大到不能整个读入内存时才走 inspect_large，它有自己的
        // next_base。offset=0 是「第一行」的旧写法，二者都必须让下一页从第 2 行开始；
        // 内存路径早已正确，流式路径曾报 nextOffset=1，让下一页重复第 1 行。
        // 直接调流式入口，不必真造 32 MiB 文件：它只按行流式读，不看文件大小。
        let root = std::fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!(
            "dsh-ops-zero-offset-large-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("lines.txt");
        std::fs::write(&path, "alpha\nbeta\ngamma\n").unwrap();
        let display = path.to_str().unwrap().to_string();
        for offset in [0usize, 1] {
            let value = inspect_large(
                std::path::PathBuf::from(&display),
                InspectArgs {
                    path: display.clone(),
                    offset,
                    limit: 1,
                    encoding: "utf-8".into(),
                    view: "text".into(),
                },
                MAX_OUTPUT_BYTES,
                false,
                None,
            )
            .unwrap();
            assert_eq!(value["items"].as_array().unwrap().len(), 1, "offset={offset}");
            assert_eq!(value["items"][0]["line"], 1, "offset={offset}");
            assert_eq!(value["nextOffset"], 2, "offset={offset}");
        }
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn legacy_zero_offset_pages_like_the_first_line() {
        // #1045: 0 is legacy for "first line", so offset=0 and offset=1 must both resume at
        // line 2 when limit=1. The base is the skipped line count plus one.
        let root = std::fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!(
            "dsh-ops-zero-offset-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("lines.txt");
        std::fs::write(&path, "alpha\nbeta\ngamma\n").unwrap();
        let display = path.to_str().unwrap().to_string();
        for offset in [0usize, 1] {
            let value = inspect_args(
                InspectArgs {
                    path: display.clone(),
                    offset,
                    limit: 1,
                    encoding: "utf-8".into(),
                    view: "text".into(),
                },
                MAX_OUTPUT_BYTES,
                false,
                None,
            )
            .unwrap();
            assert_eq!(value["items"].as_array().unwrap().len(), 1, "offset={offset}");
            assert_eq!(value["items"][0]["line"], 1, "offset={offset}");
            assert_eq!(value["nextOffset"], 2, "offset={offset}");
        }
        std::fs::remove_dir_all(&root).ok();
    }

    /// A window that ends on the last line must still deliver those lines.
    ///
    /// Measured 2026-12-25 against the shim: `offset=1, limit=<line count>` returns
    /// zero items while reporting `omitted: 0` and `complete: true`, so a caller who
    /// pages to the end of a file silently gets an empty page. The continuation advice
    /// widens `limit` to the remaining line count, which lands exactly here.
    #[test]
    #[ignore = "known defect: a window ending on the last line returns an empty page"]
    fn a_window_that_ends_on_the_last_line_returns_every_remaining_row() {
        let root = std::fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!(
            "dsh-ops-eof-window-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("lines.txt");
        std::fs::write(&path, "alpha\nbeta\ngamma\n").unwrap();
        let display = path.to_str().unwrap().to_string();
        let bytes = std::fs::read(&path).unwrap();
        let value = inspect_prepared(
            InspectArgs {
                path: display.clone(),
                offset: 1,
                limit: 3,
                encoding: "utf-8".into(),
                view: "text".into(),
            },
            PreparedInspection { path: std::path::PathBuf::from(&display), bytes },
            MAX_OUTPUT_BYTES,
            false,
            None,
        )
        .unwrap();
        assert_eq!(
            value["items"].as_array().unwrap().len(),
            3,
            "a window ending on the last line returned no rows: {value}"
        );
        assert_eq!(value["omitted"], json!(0));
        std::fs::remove_dir_all(&root).ok();
    }

    /// The same page, now with the capture sink the real call carries.
    ///
    /// `bounded()` is the only place that re-reads `items` after the sink pushes
    /// them, so this is the last difference between the passing test above and the
    /// live tool, which returns zero rows while reporting `omitted: 0`.
    #[test]
    #[ignore = "probe: does the capture branch empty the page"]
    fn a_captured_page_that_ends_on_the_last_line_still_returns_its_rows() {
        let root = std::fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!(
            "dsh-ops-eof-capture-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("lines.txt");
        std::fs::write(&path, "alpha\nbeta\ngamma\n").unwrap();
        let display = path.to_str().unwrap().to_string();
        let bytes = std::fs::read(&path).unwrap();
        let sink = ops_protocol::capture::OutputSink::default();
        let value = inspect_prepared(
            InspectArgs {
                path: display.clone(),
                offset: 1,
                limit: 3,
                encoding: "utf-8".into(),
                view: "text".into(),
            },
            PreparedInspection { path: std::path::PathBuf::from(&display), bytes },
            MAX_OUTPUT_BYTES,
            false,
            Some((&sink, true)),
        )
        .unwrap();
        assert_eq!(
            value["items"].as_array().unwrap().len(),
            3,
            "the captured page lost its rows: {value}"
        );
        std::fs::remove_dir_all(&root).ok();
    }
}
