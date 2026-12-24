#![forbid(unsafe_code)]
pub mod capture;
pub mod envelope;
pub mod frame;
pub mod search;
pub mod storage;
pub mod windows_paths;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Operation {
    pub op: Kind,
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
}
#[derive(Debug, Serialize, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Copy,
    Move,
    Remove,
}
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Pending,
    Unknown,
    Completed,
    Failed,
}
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Item {
    pub operation: Operation,
    pub revision: String,
    pub logical_bytes: u64,
    pub entries: u64,
    pub state: State,
    pub error: Option<Failure>,
}
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Job {
    pub version: u32,
    pub id: String,
    pub root: String,
    pub root_identity: String,
    pub scope: String,
    pub created: u64,
    pub protect: Vec<String>,
    pub items: Vec<Item>,
}
/// A failed request.
///
/// `effect_state` answers the question a caller must not get wrong: did anything
/// happen? `none` — nothing was written. `applied` — the change is published even
/// though the call failed, so repeating it is wrong. `unknown` — the failure was
/// caught mid-flight and the caller has to go and look.
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Failure {
    pub code: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<Box<str>>,
    pub phase: Box<str>,
    pub retryable: bool,
    pub effect_state: Box<str>,
    pub next_action: Box<str>,
    pub message: String,
}
impl Failure {
    pub fn new(code: &str, message: impl ToString) -> Self {
        Self {
            code: code.into(),
            reason: None,
            phase: "preflight".into(),
            retryable: false,
            effect_state: "none".into(),
            next_action: match code {
                "ERR_INVALID_ENCODING" => "Use a dedicated document/binary reader, or inspect with view=hex; do not replace invalid bytes with lossy text.",
                "METADATA_UNSUPPORTED" => "Use a filesystem/platform or dedicated tool that preserves the source metadata. Changing the permission selector or blindly retrying cannot repair this limitation.",
                "LOCK_UNSUPPORTED" => "Use a local drive or the shell for this filesystem; retrying cannot add lock support.",
                "PATH_CHANGED" => "Restart the query; the directory changed during enumeration. No complete result is available.",
                "REFERENCE_EXPIRED" => "Release the expired result and acquire a new observation; references never grant authority.",
                "REVISION_CONFLICT" => "Inspect the current revision before preparing a new request; do not blindly retry.",
                "CREDENTIAL_DENIED" => "Choose a non-credential path; do not bypass the credential fence or change the permission selector to remove it.",
                "PATH_RESTRICTED" => "Inspect the real path and linked/special components; do not bypass no-follow protection.",
                _ => "Correct the request or inspect the manifest.",
            }.into(),
            message: message.to_string(),
        }
    }
    /// Only actual authorization-mode/root denials may carry selector advice.
    pub fn policy(reason: &str, message: impl ToString) -> Self {
        let mut failure = Self::new("POLICY_DENIED", message);
        failure.reason = Some(reason.into());
        failure
    }
    pub fn unknown(message: impl ToString) -> Self {
        let mut e = Self::new("RESULT_UNKNOWN", message);
        e.phase = "execute".into();
        e.effect_state = "unknown".into();
        e.next_action = "Inspect postconditions; never blindly retry this item.".into();
        e
    }
}
impl From<std::io::Error> for Failure {
    fn from(e: std::io::Error) -> Self {
        let code = match e.kind() {
            std::io::ErrorKind::NotFound => "NOT_FOUND",
            std::io::ErrorKind::PermissionDenied => "ACCESS_DENIED",
            std::io::ErrorKind::AlreadyExists => "REVISION_CONFLICT",
            _ => "IO_ERROR",
        };
        Self::new(code, e)
    }
}
impl From<serde_json::Error> for Failure {
    fn from(e: serde_json::Error) -> Self {
        Self::new("INVALID_ARGUMENT", e)
    }
}
/** Roots prepared once for a traversal: normal forms, their `/` prefixes, folding. */
pub struct DenyIndex {
    roots: Vec<String>,
    prefixes: Vec<String>,
    folded: bool,
    names: bool,
}
fn normalize_path(value: impl AsRef<str>, folded: bool) -> String {
    let text = value.as_ref().replace('\\', "/");
    let text = text.strip_prefix("//?/").unwrap_or(&text).to_owned();
    if folded {
        text.to_lowercase()
    }
    else {
        text
    }
}
fn credential_name(target: &str) -> bool {
    static NAMES: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    NAMES
        .get_or_init(|| {
            regex::Regex::new(r"(?i)(^|/)(id_(rsa|dsa|ecdsa|ed25519)(\.|$)|[^/]*credentials[^/]*\.(json|ya?ml|ini)$|service-account[^/]*\.json$|\.env(\.|$))").expect("fixed credential expression")
        })
        .is_match(target)
}
/// The one place a paginated result decides its terminal status.
///
/// `status` is what a caller reads first and `complete` is what says whether more exists; when
/// the two were written out separately at each site, five of them disagreed (a page cut by the
/// row limit, the byte budget, a pending batch or a pageable reference all reported
/// `completed`). Both now come from the same fact. `ops-batch` keeps its own `planned`/`unknown`
/// because "not run yet" is a different question from "not all of it came back".
pub fn status_of(complete: bool) -> &'static str {
    if complete { "completed" } else { "partial_completion" }
}
impl Request {
    /// The budget output assembly must respect.
    ///
    /// A request that never went through envelope decoding carries 0 here — the field is
    /// `serde(skip)` — and 0 would make every page emit nothing. Treat 0 as "unspecified" and
    /// fall back to the ceiling, which is what every caller got before the budget was threaded
    /// down into the search pager.
    pub fn page_budget(&self) -> usize {
        if self.output_budget == 0 {
            crate::envelope::MAX_OUTPUT_BYTES
        } else {
            self.output_budget
        }
    }
    /// The workspace root as a path, for rendering a relative display path.
    pub fn root_path(&self) -> std::path::PathBuf {
        std::path::PathBuf::from(&self.root)
    }
    /// Apply the host's credential policy to each actual traversal target.
    ///
    /// Prepared once per traversal: normalising thirteen roots on every entry costs more
    /// than the traversal itself, so callers that walk a tree build a [`DenyIndex`].
    pub fn deny_index(&self) -> DenyIndex {
        let folded = cfg!(windows) || self.windows_paths;
        let roots: Vec<String> = self
            .deny_roots
            .iter()
            .map(|root| normalize_path(root, folded))
            .collect();
        let prefixes = roots
            .iter()
            .map(|root| format!("{}/", root.trim_end_matches('/')))
            .collect();
        DenyIndex { roots, prefixes, folded, names: self.deny_credential_names }
    }
    /// The same policy as [`Request::denies_path`], against a prepared index.
    pub fn denies_with(&self, index: &DenyIndex, path: &std::path::Path) -> bool {
        let target = normalize_path(path.to_string_lossy(), index.folded);
        if index
            .roots
            .iter()
            .zip(index.prefixes.iter())
            .any(|(root, prefix)| target == *root || target.starts_with(prefix.as_str()))
        {
            return true;
        }
        if !index.names {
            return false;
        }
        credential_name(&target)
    }
    pub fn denies_path(&self, path: &std::path::Path) -> bool {
        self.denies_with(&self.deny_index(), path)
    }
    pub fn authorize_path(&self, path: &std::path::Path) -> Result<()> {
        if self.denies_path(path) {
            return Err(Failure::new(
                "CREDENTIAL_DENIED",
                "Credential location refused by the operator's file policy",
            ));
        }
        if self.windows_paths {
            for component in path.components() {
                if let std::path::Component::Normal(name) = component {
                    windows_paths::validate_name(
                        name.to_str()
                            .ok_or_else(|| Failure::new("INVALID_ARGUMENT", "Non-UTF8 path"))?,
                    )?;
                }
            }
        }
        Ok(())
    }
    /// The denied roots as paths, in the lexical form the traversal compares
    /// against. The host sends absolute, canonicalized paths.
    pub fn deny_roots_paths(&self) -> Vec<std::path::PathBuf> {
        self.deny_roots
            .iter()
            .map(std::path::PathBuf::from)
            .collect()
    }
    /// Validates the optional host cache directory from the trusted envelope.
    ///
    /// The directory is only a hint: this crate never creates it, and an absent
    /// or unusable directory must degrade to the walk. Rejecting a malformed one
    /// here keeps a relative, oversized or NUL-bearing path from reaching the
    /// index layer where it could be joined to a workspace path.
    pub fn validate_cache_dir(&self) -> Result<()> {
        if let Some(directory) = &self.cache_dir {
            // Compare encoded bytes (WTF-8 on Windows), so a NUL or an oversized
            // UTF-16 path is measured the same way the OS encodes it.
            let encoded = directory.as_os_str().as_encoded_bytes();
            if !directory.is_absolute()
                || encoded.is_empty()
                || encoded.len() > 4096
                || encoded.contains(&0)
            {
                return Err(Failure::new(
                    "INVALID_ARGUMENT",
                    "cache_dir must be an absolute path of 1..4096 encoded bytes without NUL",
                ));
            }
        }
        Ok(())
    }
}
pub type Result<T> = std::result::Result<T, Failure>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    #[serde(skip)]
    pub output_sink: Option<std::rc::Rc<capture::OutputSink>>,
    #[serde(skip)]
    pub output_budget: usize,
    // ^ set from the decoded envelope's budget; 0 means "no transport told us".
    /// Trusted envelope metadata; never accepted from the tool argument/request data plane.
    #[serde(skip)]
    pub storage: Option<storage::StorageContext>,
    /// Host-provided cache directory for the ops-index snapshot.
    ///
    /// Trusted envelope metadata: the host writes it on the request object and it
    /// is never read from a tool's `args`; model-visible arguments cannot set it.
    /// The wire name is `cache_dir`, matching the other request fields
    /// (`read_only`, `deny_roots`).
    ///
    /// `None` means the index is disabled for this request and every caller keeps
    /// the existing walk semantics. When present it must be an absolute path the
    /// host created private (0700 on POSIX); the worker never invents or widens
    /// it, and an unusable directory falls back to the walk without an error.
    #[serde(default)]
    pub cache_dir: Option<std::path::PathBuf>,
    pub root: String,
    #[serde(default)]
    pub read_only: bool,
    /// Delegation can strengthen POSIX checks to the originating Windows path semantics.
    #[serde(default)]
    pub windows_paths: bool,
    #[serde(default)]
    pub write_roots: Option<Vec<String>>,
    /// Absolute roots the traversal must not descend into or report. The host
    /// fills this with credential locations; the worker never reads them, so a
    /// glob or grep cannot even name them.
    #[serde(default)]
    pub deny_roots: Vec<String>,
    #[serde(default)]
    pub deny_credential_names: bool,
    #[serde(default)]
    pub root_identity: String,
    pub scope: String,
    pub tool: String,
    pub args: Value,
    #[serde(default)]
    pub job_id: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BatchArgs {
    pub action: String,
    #[serde(default)]
    pub operations: Vec<Operation>,
    pub operations_ref: Option<String>,
    #[serde(default)]
    pub protect: Vec<String>,
    pub id: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ResultArgs {
    pub action: String,
    pub id: Option<String>,
    pub items: Option<Vec<Value>>,
    #[serde(default)]
    pub offset: usize,
    pub limit: Option<usize>,
    pub max_bytes: Option<usize>,
    pub ttl_ms: Option<u64>,
    pub fields: Option<Vec<String>>,
    pub equals: Option<std::collections::BTreeMap<String, Value>>,
}

impl Job {
    pub fn authorize(&self, request: &Request) -> Result<()> {
        if self.version != 1
            || self.scope != request.scope
            || self.root != request.root
            || self.root_identity != request.root_identity
        {
            return Err(Failure::new(
                "POLICY_DENIED",
                "Job scope, root or version mismatch",
            ));
        }
        Ok(())
    }
}
#[cfg(test)]
mod deny_index_tests {
    use super::Request;

    fn request(deny_roots: Vec<&str>, names: bool) -> Request {
        serde_json::from_value(serde_json::json!({
            "root": "C:/work",
            "scope": "s1",
            "tool": "glob",
            "args": {},
            "windows_paths": true,
            "deny_roots": deny_roots,
            "deny_credential_names": names
        }))
        .expect("request")
    }

    #[test]
    fn the_prepared_index_answers_like_the_single_shot_check() {
        let req = request(vec!["C:/Users/x/.ssh", "C:/Users/x/.aws/"], true);
        let index = req.deny_index();
        let cases = [
            (r"C:\Users\x\.ssh\id_rsa", true),
            ("C:/Users/x/.ssh", true),
            ("c:/users/x/.AWS/config", true),
            ("C:/work/lib/a.js", false),
            ("C:/Users/x/notes.txt", false),
            ("C:/Users/x/.env", true),
        ];
        for (path, expected) in cases {
            let single = req.denies_path(std::path::Path::new(path));
            let prepared = req.denies_with(&index, std::path::Path::new(path));
            assert_eq!(prepared, expected, "{path}");
            assert_eq!(prepared, single, "{path} disagrees with the single-shot check");
        }
    }

    #[test]
    fn an_empty_policy_denies_nothing_but_still_honours_the_name_rule() {
        let quiet = request(vec![], false);
        let index = quiet.deny_index();
        assert!(!quiet.denies_with(&index, std::path::Path::new("C:/work/.env")));
        let named = request(vec![], true);
        let named_index = named.deny_index();
        assert!(named.denies_with(&named_index, std::path::Path::new("C:/work/.env")));
    }
}
