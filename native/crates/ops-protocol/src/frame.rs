//! Resident (--serve) framing: one JSON request per line, one JSON answer per line.
//!
//! The one-shot mode reads stdin to EOF, so it never had to say where a request ends.
//! A long-lived worker does: a frame is one NDJSON line, and the answer is one line.
//! Missing bytes are never guessed -- a truncated frame is an error, not a request.
use crate::{
    Failure, Result,
    envelope::{self, Decoded},
};
use serde_json::{Value, json};

/// A frame is one request plus its newline, so the cap is the one-shot cap.
pub const MAX_FRAME_BYTES: usize = envelope::MAX_REQUEST_BYTES;
pub const FRAME_TOO_LARGE: &str = "Frame exceeds 2 MiB";

/// Trim the line terminator only.
pub fn strip(line: &[u8]) -> &[u8] {
    let mut end = line.len();
    if end > 0 && line[end - 1] == b'\n' {
        end -= 1;
    }
    if end > 0 && line[end - 1] == b'\r' {
        end -= 1;
    }
    &line[..end]
}

/// Blank lines are keep-alives: no request, no answer.
pub fn is_blank(frame: &[u8]) -> bool {
    frame.iter().all(u8::is_ascii_whitespace)
}

pub fn decode(frame: &[u8]) -> Result<Decoded> {
    if frame.len() > MAX_FRAME_BYTES {
        return Err(Failure::new("OUTPUT_LIMIT", FRAME_TOO_LARGE));
    }
    envelope::decode(frame)
}

/// A malformed frame still gets the process default deadline.
pub fn budget_of(frame: &[u8]) -> envelope::Budget {
    envelope::decode(frame)
        .map(|decoded| decoded.budget)
        .unwrap_or_default()
}

pub fn request_id_of(frame: &[u8]) -> Option<String> {
    envelope::decode(frame)
        .ok()
        .and_then(|decoded| decoded.request_id)
}


/// A deadline that fired is not "no effects": the answer was never produced.
pub fn timeout_error(effect_state: &str) -> Value {
    let mut failure = Failure::unknown(
        "Worker deadline expired before the request produced a result; inspect postconditions.",
    );
    failure.code = "TIMEOUT".into();
    failure.phase = "execute".into();
    failure.effect_state = effect_state.into();
    failure.next_action = if effect_state == "none" {
        "Narrow the request or raise the budget; nothing was written.".into()
    } else {
        "Inspect postconditions or the job audit before retrying; the write may have landed.".into()
    };
    json!({"status": "error", "error": failure})
}

/// Echo the caller id so a pipelined client can match answers to frames. Answers
/// without an id stay byte-identical to the one-shot stream.
pub fn tag(encoded: Vec<u8>, id: Option<&str>) -> Vec<u8> {
    let Some(id) = id else { return encoded };
    let Ok(text) = std::str::from_utf8(&encoded) else {
        return encoded;
    };
    let Ok(mut value) = serde_json::from_str::<Value>(text.trim_end()) else {
        return encoded;
    };
    if let Value::Object(map) = &mut value {
        map.insert("requestId".into(), Value::String(id.into()));
    }
    match serde_json::to_vec(&value) {
        Ok(mut bytes) => {
            bytes.push(b'\n');
            bytes
        }
        Err(_) => encoded,
    }
}

pub fn encode_error(value: &Value, budget: envelope::Budget, may_mutate: bool) -> Vec<u8> {
    envelope::encode_result(value, budget, may_mutate).unwrap_or_else(|_| {
        b"{\"status\":\"error\",\"error\":{\"code\":\"RESULT_UNKNOWN\",\"effectState\":\"unknown\"}}\n"
            .to_vec()
    })
}

#[cfg(test)]
mod tests;

