use super::*;
use serde_json::json;

fn request(envelope: bool) -> Vec<u8> {
    let body = json!({"root": "C:/work", "scope": "s", "tool": "stat", "args": {}});
    let value = if envelope {
        json!({
            "version": 1,
            "requestId": "req-1",
            "component": "file",
            "budget": {"timeoutMs": 1000, "maxBytes": 4096},
            "request": body,
        })
    } else {
        body
    };
    serde_json::to_vec(&value).unwrap()
}

#[test]
fn strip_removes_the_terminator_only() {
    assert_eq!(strip(b"{}"), b"{}");
    assert_eq!(strip(b"{}\n"), b"{}");
    assert_eq!(strip(b"{}\r\n"), b"{}");
    // A stray CR inside the payload is data, not a terminator.
    assert_eq!(strip(b"a\rb\n"), b"a\rb");
    assert_eq!(strip(b"\n"), b"");
}

#[test]
fn blank_lines_carry_no_request() {
    assert!(is_blank(b""));
    assert!(is_blank(b" \t\r"));
    assert!(!is_blank(b"{}"));
    assert!(!is_blank(b"x"));
}

#[test]
fn oversized_frames_are_refused_before_parsing() {
    let huge = vec![b' '; MAX_FRAME_BYTES + 1];
    let error = match decode(&huge) {
        Ok(_) => panic!("an oversized frame must not decode"),
        Err(error) => error,
    };
    assert_eq!(error.code, "OUTPUT_LIMIT");
    assert_eq!(error.message, FRAME_TOO_LARGE);
    assert_eq!(&*error.effect_state, "none");
}

#[test]
fn id_is_read_from_the_envelope_and_absent_for_bare_requests() {
    assert_eq!(request_id_of(&request(true)).as_deref(), Some("req-1"));
    assert_eq!(request_id_of(&request(false)), None);
    let decoded = decode(&request(true)).unwrap();
    assert_eq!(decoded.budget.timeout_ms, 1000);
    assert_eq!(decoded.budget.max_bytes, 4096);
}

#[test]
fn a_malformed_frame_still_gets_the_default_deadline() {
    let budget = budget_of(b"{ not json");
    assert_eq!(budget.timeout_ms, envelope::DEFAULT_TIMEOUT_MS);
    assert_eq!(budget.max_bytes, envelope::DEFAULT_OUTPUT_BYTES);
}

#[test]
fn timeout_never_claims_nothing_happened() {
    let unknown = timeout_error("unknown");
    assert_eq!(unknown["status"], "error");
    assert_eq!(unknown["error"]["code"], "TIMEOUT");
    assert_eq!(unknown["error"]["effectState"], "unknown");
    assert_eq!(unknown["error"]["phase"], "execute");
    assert!(unknown["error"]["nextAction"].as_str().unwrap().contains("Inspect"));
    let none = timeout_error("none");
    assert_eq!(none["error"]["effectState"], "none");
    assert!(none["error"]["nextAction"].as_str().unwrap().contains("nothing was written"));
}

#[test]
fn answers_echo_the_caller_id_without_touching_bytes_when_absent() {
    let encoded = b"{\"status\":\"completed\"}\n".to_vec();
    assert_eq!(tag(encoded.clone(), None), encoded);
    let tagged = tag(encoded, Some("req-9"));
    assert_eq!(tagged.last(), Some(&b'\n'));
    let value: Value = serde_json::from_slice(&tagged).unwrap();
    assert_eq!(value["requestId"], "req-9");
    assert_eq!(value["status"], "completed");
}

#[test]
fn an_over_budget_answer_is_replaced_not_truncated() {
    let budget = envelope::Budget { timeout_ms: 1000, max_bytes: 1024 };
    let big = json!({"status": "completed", "items": ["x".repeat(4096)]});
    let encoded = encode_error(&big, budget, true);
    assert_eq!(encoded.last(), Some(&b'\n'));
    let value: Value = serde_json::from_slice(&encoded).unwrap();
    assert_eq!(value["status"], "error");
    assert_eq!(value["error"]["code"], "OUTPUT_LIMIT");
}

