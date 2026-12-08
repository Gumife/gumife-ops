#![forbid(unsafe_code)]
use dsh_ops_core::{
    contract::{
        Failure, Request,
        envelope::{self, Budget},
        frame,
    },
    dispatch,
};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
    mpsc,
};
use std::time::Duration;

fn may_mutate(request: &Request) -> bool {
    !request.read_only
        && !matches!(
            request.tool.as_str(),
            "discover_tool"
                | "inspect_local_file"
                | "read_files"
                | "read_table"
                | "read_docx"
                | "read_pdf"
                | "glob"
                | "grep"
                | "diff"
                | "stat"
        )
        && !(request.tool == "result"
            && request
                .args
                .get("action")
                .and_then(serde_json::Value::as_str)
                == Some("page"))
}

fn write_quiet(bytes: &[u8]) {
    let stdout = std::io::stdout();
    let mut lock = stdout.lock();
    let _ = lock.write_all(bytes);
    let _ = lock.flush();
}

fn answer(value: &Value, budget: Budget, mutating: bool) -> Vec<u8> {
    frame::encode_error(value, budget, mutating)
}

/// One-shot mode: stdin is the whole request, EOF ends it. Unchanged contract.
fn one_shot() {
    let mut budget = Budget::default();
    let mut mutating = false;
    let value = (|| {
        let mut bytes = Vec::new();
        std::io::stdin()
            .take((envelope::MAX_REQUEST_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .map_err(Failure::from)?;
        let mut decoded = envelope::decode(&bytes)?;
        budget = decoded.budget;
        decoded.request.output_budget = budget.max_bytes;
        mutating = may_mutate(&decoded.request);
        // The host also owns cancellation. This process-local deadline covers direct callers;
        // interruption exits nonzero so the bridge reports unknown effects, never completion.
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(budget.timeout_ms));
            std::process::exit(124);
        });
        dispatch(decoded.request)
    })();
    let output = match value {
        Ok(value) => value,
        Err(error) => json!({"status":"error","error":error}),
    };
    write_quiet(&answer(&output, budget, mutating));
}

/// Exactly one writer answers a frame: the worker if it finishes, the watchdog if
/// the deadline fires first. A frame is never answered twice and never left empty.
struct Answer {
    gate: Mutex<()>,
    done: AtomicBool,
}
impl Answer {
    fn new() -> Self {
        Self {
            gate: Mutex::new(()),
            done: AtomicBool::new(false),
        }
    }
    fn publish(&self, write: impl FnOnce()) -> bool {
        let _guard = self
            .gate
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if self.done.swap(true, Ordering::SeqCst) {
            return false;
        }
        write();
        true
    }
}

/// Resident mode: one request per line, one answer per line. A frame that fails,
/// times out or is malformed ends that frame -- never the stream, unless the
/// deadline fired, in which case the process exits nonzero and the client rebuilds it.
fn serve() {
    let stdin = std::io::stdin();
    let mut reader = BufReader::new(stdin.lock());
    loop {
        let mut line = Vec::new();
        match reader.read_until(b'\n', &mut line) {
            Ok(0) => break,
            Ok(_) => {}
            Err(_) => break,
        }
        let body = frame::strip(&line);
        if frame::is_blank(body) {
            continue;
        }
        if body.len() > frame::MAX_FRAME_BYTES {
            let value = json!({"status":"error","error": Failure::new("OUTPUT_LIMIT", frame::FRAME_TOO_LARGE)});
            write_quiet(&answer(&value, Budget::default(), false));
            continue;
        }
        let decoded = frame::decode(body);
        let (budget, mutating) = match &decoded {
            Ok(decoded) => (decoded.budget, may_mutate(&decoded.request)),
            Err(_) => (Budget::default(), false),
        };
        let id = frame::request_id_of(body);
        let gate = Arc::new(Answer::new());
        let (finished, wait) = mpsc::channel::<()>();
        {
            let gate = Arc::clone(&gate);
            let id = id.clone();
            std::thread::spawn(move || {
                if wait.recv_timeout(Duration::from_millis(budget.timeout_ms)).is_ok() {
                    return;
                }
                let effect = if mutating { "unknown" } else { "none" };
                let payload = frame::tag(
                    answer(&frame::timeout_error(effect), budget, mutating),
                    id.as_deref(),
                );
                // The operation may still be running and cannot be undone here, so the
                // process exits nonzero and the client discards this instance.
                if gate.publish(|| write_quiet(&payload)) {
                    std::process::exit(124);
                }
            });
        }
        let value = match decoded {
            Ok(mut decoded) => {
                decoded.request.output_budget = decoded.budget.max_bytes;
                match dispatch(decoded.request) {
                    Ok(value) => value,
                    Err(error) => json!({"status":"error","error":error}),
                }
            }
            Err(error) => json!({"status":"error","error":error}),
        };
        let payload = frame::tag(answer(&value, budget, mutating), id.as_deref());
        let published = gate.publish(|| write_quiet(&payload));
        let _ = finished.send(());
        if !published {
            // The watchdog owns this frame; it exits the process after writing.
            return;
        }
    }
}

/// Advertised so a client can decide between one-shot and resident before it
/// commits to either: the frame protocol is a capability of the binary, not of
/// the source tree that built it.
fn capabilities() -> Value {
    json!({
        "worker": "dsh-ops-worker",
        "version": env!("CARGO_PKG_VERSION"),
        "protocol": 1,
        "serve": true,
        "bash": true,
    })
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|argument| argument == "--version") {
        println!("dsh-ops-worker {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    if args.iter().any(|argument| argument == "--capabilities") {
        println!("{}", capabilities());
        return;
    }
    if args.iter().any(|argument| argument == "--serve") {
        serve();
        return;
    }
    one_shot();
}

#[cfg(test)]
mod tests {
    use super::capabilities;

    #[test]
    fn capabilities_advertise_the_frame_protocol() {
        let value = capabilities();
        assert_eq!(value["serve"], serde_json::Value::Bool(true));
        assert_eq!(value["protocol"], serde_json::Value::from(1));
        assert_eq!(value["worker"], serde_json::Value::from("dsh-ops-worker"));
        assert_eq!(value["bash"], serde_json::Value::from(true));
        assert!(value["version"].as_str().is_some_and(|version| !version.is_empty()));
    }
}
