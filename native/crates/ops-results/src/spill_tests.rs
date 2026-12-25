//! What `finish` does when the value it was handed cannot be spilled.
use super::*;
use crate::contract::storage::StorageContext;
use serde_json::json;

/// A request that gets past the early return: storage present, read-only, tiny budget.
fn request() -> Request {
    let root = std::env::temp_dir();
    let mut request: Request = serde_json::from_value(json!({
        "root": root,
        "scope": "test",
        "tool": "read_files",
        "args": {},
    }))
    .unwrap();
    request.read_only = true;
    request.output_budget = 10;
    request.storage = Some(StorageContext {
        windows_write_sid: None,
        root: root.to_string_lossy().into(),
        authority_id: "b".repeat(64),
        allowed_tools: vec!["read_files".into()],
    });
    request
}

/// `needs_spill` is true for any value over the budget, including a bare string, and a
/// string has no `items` to drop. Before this was total, that pairing panicked on the map
/// cast and took the whole call down instead of answering.
#[test]
fn an_oversized_scalar_comes_back_unchanged() {
    let request = request();
    let value = json!("x".repeat(100));
    let finished = finish(&request, value.clone());
    assert_eq!(finished, value);
}

/// The object path still runs: the guard must not swallow the case it was added beside.
/// A read-only request cannot write reference storage, and the answer has to say so
/// instead of quietly presenting the overflow as complete.
#[test]
fn a_read_only_overflow_is_refused_and_reported() {
    let request = request();
    let value = json!({"items": [1, 2, 3], "status": "ok"});
    let finished = finish(&request, value);
    assert_eq!(finished["items"], json!([]), "inline items are cleared: {finished}");
    assert_eq!(finished["storageError"]["code"], json!("POLICY_DENIED"), "{finished}");
    assert_eq!(finished["complete"], json!(false), "{finished}");
}