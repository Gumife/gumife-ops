//! Resident command execution: the worker runs one command per request.
//!
//! The host subprocess service charges one Electron runner per spawn, which dominates
//! a short command. This component runs the same argv from the worker that is already
//! resident, so the per-call cost is the command itself. Semantics stay one process per
//! command: no shell state carries between calls.
use crate::contract::{Failure, Result, Request};
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

const MAX_ARGV: usize = 64;
const DEFAULT_TIMEOUT_MS: u64 = 300_000;
const DEFAULT_TEXT_BYTES: usize = 64_000;
const POLL: Duration = Duration::from_millis(5);

/// One captured stream: the model-visible text, how much arrived in total, and
/// where the overflow went when the caller asked for a spill file.
struct Captured {
    text: Vec<u8>,
    total: u64,
    truncated: bool,
    spill: Option<PathBuf>,
}

impl Captured {
    fn value(&self) -> Value {
        let text = String::from_utf8_lossy(&self.text).into_owned();
        json!({
            "text": text,
            "truncated": self.truncated,
            "bytesTotal": self.total,
            "bytes": self.text.len(),
            "spillPath": self.spill.as_ref().map(|path| path.to_string_lossy().into_owned()),
        })
    }
}

fn read_limited(
    mut source: impl Read,
    cap: usize,
    spill: Option<PathBuf>,
) -> Captured {
    let mut text = Vec::new();
    let mut total = 0u64;
    let mut truncated = false;
    let mut sink = spill.as_ref().and_then(|path| std::fs::File::create(path).ok());
    let mut buffer = [0u8; 16 * 1024];
    loop {
        let read = match source.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => read,
            Err(_) => break,
        };
        total += read as u64;
        let room = cap.saturating_sub(text.len());
        if room > 0 {
            let take = room.min(read);
            text.extend_from_slice(&buffer[..take]);
            if take < read {
                truncated = true;
            }
        } else {
            truncated = true;
        }
        if let Some(file) = sink.as_mut() {
            // The spill file is the honest copy: it keeps everything the cap dropped.
            let _ = file.write_all(&buffer[..read]);
        }
    }
    Captured { text, total, truncated, spill: spill.filter(|_| total > 0) }
}

/// Drain one stream on its own thread so a full pipe never deadlocks the other.
fn spawn_reader<R: Read + Send + 'static>(
    index: usize,
    source: Option<R>,
    cap: usize,
    spill: Option<PathBuf>,
    sender: mpsc::Sender<(usize, Captured)>,
) {
    std::thread::spawn(move || {
        let captured = source
            .map(|stream| read_limited(stream, cap, spill))
            .unwrap_or(Captured {
                text: Vec::new(),
                total: 0,
                truncated: false,
                spill: None,
            });
        let _ = sender.send((index, captured));
    });
}

fn text_cap(request: &Request) -> usize {
    let asked = request
        .args
        .get("maxBytes")
        .and_then(Value::as_u64)
        .map(|value| value as usize)
        .unwrap_or(DEFAULT_TEXT_BYTES);
    // Two streams share one envelope budget, so each gets half of what is left
    // after the envelope itself. A cap that cannot fit is not a cap.
    let budget = request.output_budget.max(4096);
    let share = budget.saturating_sub(4096) / 2;
    asked.clamp(1024, share.max(1024))
}

fn string_arg(args: &Value, key: &str) -> Option<String> {
    args.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn spill_arg(args: &Value, key: &str) -> Result<Option<PathBuf>> {
    match args.get(key).and_then(Value::as_str) {
        None => Ok(None),
        Some(path) if !Path::new(path).is_absolute() => Err(Failure::new(
            "INVALID_ARGUMENT",
            format!("{key} must be an absolute path"),
        )),
        Some(path) => Ok(Some(PathBuf::from(path))),
    }
}

/// Run one command and answer with its streams, exit status and duration.
pub fn run(request: &Request) -> Result<Value> {
    let argv: Vec<String> = request
        .args
        .get("argv")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
    if argv.is_empty() || argv.len() > MAX_ARGV || argv[0].is_empty() {
        return Err(Failure::new(
            "INVALID_ARGUMENT",
            "Run the command as a non-empty argv of at most 64 strings",
        ));
    }
    if !Path::new(&argv[0]).is_absolute() {
        return Err(Failure::new(
            "INVALID_ARGUMENT",
            "The program must be an absolute path; PATH lookup belongs to the caller",
        ));
    }
    let cwd = string_arg(&request.args, "cwd").unwrap_or_else(|| request.root.clone());
    if !Path::new(&cwd).is_absolute() {
        return Err(Failure::new("INVALID_ARGUMENT", "cwd must be absolute"));
    }
    // Zero is a deliberate "no deadline" (a background job), not a missing value.
    let deadline = match request.args.get("timeoutMs").and_then(Value::as_u64) {
        Some(0) => None,
        Some(ms) => Some(Duration::from_millis(ms)),
        None => Some(Duration::from_millis(DEFAULT_TIMEOUT_MS)),
    };
    let cap = text_cap(request);
    let stdout_spill = spill_arg(&request.args, "stdoutSpill")?;
    let stderr_spill = spill_arg(&request.args, "stderrSpill")?;

    let mut command = Command::new(&argv[0]);
    command
        .args(&argv[1..])
        .current_dir(&cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(env) = request.args.get("env").and_then(Value::as_object) {
        for (key, value) in env {
            if let Some(value) = value.as_str() {
                command.env(key, value);
            }
        }
    }

    let started = Instant::now();
    let mut child = command.spawn().map_err(|error| {
        Failure::new(
            "SPAWN_FAILED",
            format!("Could not start {}: {error}", argv[0]),
        )
    })?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let (sender, receiver) = mpsc::channel();
    spawn_reader(0, stdout, cap, stdout_spill.clone(), sender.clone());
    spawn_reader(1, stderr, cap, stderr_spill.clone(), sender.clone());
    drop(sender);

    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) => {}
            Err(_) => break None,
        }
        if deadline.is_some_and(|deadline| started.elapsed() >= deadline) {
            // The deadline belongs to the command: kill it and answer, so the
            // caller learns "timed out" instead of losing the instance.
            let _ = child.kill();
            let _ = child.wait();
            timed_out = true;
            break None;
        }
        std::thread::sleep(POLL);
    };
    let mut streams = [
        Captured { text: Vec::new(), total: 0, truncated: false, spill: None },
        Captured { text: Vec::new(), total: 0, truncated: false, spill: None },
    ];
    for _ in 0..2 {
        match receiver.recv_timeout(Duration::from_secs(5)) {
            Ok((index, captured)) => streams[index] = captured,
            Err(_) => break,
        }
    }
    let duration = started.elapsed().as_millis() as u64;
    let exit_code = status.and_then(|status| status.code());
    Ok(json!({
        "status": if timed_out { "timedout" } else { "completed" },
        "exitCode": exit_code,
        "signal": status.and_then(|status| status.code()).is_none() && !timed_out,
        "durationMs": duration,
        "timedOut": timed_out,
        "stdout": streams[0].value(),
        "stderr": streams[1].value(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn request(args: Value) -> Request {
        serde_json::from_value(json!({
            "root": std::env::temp_dir().to_string_lossy(),
            "scope": "test",
            "tool": "bash",
            "args": args,
        }))
        .expect("request")
    }

    fn shell() -> String {
        if cfg!(windows) {
            // A forward-slash program path makes cmd.exe itself report a syntax
            // error, so the fixture uses the native separator.
            "C:\\Windows\\System32\\cmd.exe".to_owned()
        } else {
            "/bin/sh".to_owned()
        }
    }

    fn shell_argv(script: &str) -> Value {
        if cfg!(windows) {
            // /d keeps a machine-wide AutoRun script out of the test: this host has one
            // that turns a quoted /c argument into a syntax error.
            json!([shell(), "/d", "/c", script])
        } else {
            json!([shell(), "-c", script])
        }
    }

    #[test]
    fn captures_stdout_and_exit_code() {
        let value = run(&request(json!({ "argv": shell_argv("echo hi") }))).expect("run");
        assert_eq!(value["status"], json!("completed"));
        assert_eq!(value["exitCode"], json!(0));
        assert!(value["stdout"]["text"].as_str().unwrap().contains("hi"));
    }

    #[test]
    fn reports_a_nonzero_exit_without_calling_it_a_failure() {
        let value = run(&request(json!({ "argv": shell_argv("exit 3") }))).expect("run");
        assert_eq!(value["status"], json!("completed"));
        assert_eq!(value["exitCode"], json!(3));
    }

    #[test]
    fn a_short_stream_is_not_marked_truncated() {
        let value = run(&request(json!({
            "argv": shell_argv("echo 0123456789"),
            "maxBytes": 1024,
        })))
        .expect("run");
        assert!(value["stdout"]["text"].as_str().unwrap().contains("0123456789"));
        assert!(value["stdout"]["bytesTotal"].as_u64().unwrap() >= 10);
        assert_eq!(value["stdout"]["truncated"], json!(false));
    }

    #[test]
    fn rejects_a_program_that_is_not_absolute() {
        let error = run(&request(json!({ "argv": ["cmd.exe", "/c", "echo hi"] }))).unwrap_err();
        assert_eq!(error.code, "INVALID_ARGUMENT");
    }

    #[test]
    fn reports_a_missing_program_as_a_spawn_failure() {
        let error = run(&request(json!({ "argv": [std::env::temp_dir().join("nope-not-here").to_string_lossy()] })))
            .unwrap_err();
        assert_eq!(error.code, "SPAWN_FAILED");
    }

    #[test]
    fn a_deadline_kills_the_command_and_answers_timedout() {
        let script = if cfg!(windows) { "ping -n 6 127.0.0.1 > nul" } else { "sleep 5" };
        let value = run(&request(json!({ "argv": shell_argv(script), "timeoutMs": 150 }))).expect("run");
        assert_eq!(value["status"], json!("timedout"));
        assert_eq!(value["timedOut"], json!(true));
    }

    #[test]
    fn a_spill_file_keeps_what_the_cap_dropped() {
        let dir = std::env::current_dir()
            .expect("cwd")
            .join("target")
            .join(format!("bash-spill-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("dir");
        let path = dir.join("stdout.txt");
        let value = run(&request(json!({
            "argv": shell_argv("echo 0123456789abcdef"),
            "maxBytes": 1024,
            "stdoutSpill": path.to_string_lossy(),
        })))
        .expect("run");
        assert_eq!(value["stdout"]["spillPath"], json!(path.to_string_lossy()));
        let spilled = std::fs::read_to_string(&path).expect("spill");
        assert!(spilled.starts_with("0123456789abcdef"));
        // The spill file is the whole stream: the cap only limits the answer.
        assert!(spilled.len() >= 16);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
