# Resident worker protocol (`--serve`)

中文摘要：worker 新增 `--serve` 常驻模式，一行一帧；JS 侧 `lib/execution/resident.js` 复用同一进程，`lib/execution/resident-client.js` 按调用决定用常驻还是一次性，默认 `residentWorker: "auto"`。

`dsh-ops-worker` historically ran one request per process: stdin was the whole envelope, so the
worker could not tell where one request ended and the next began. `--serve` adds a second mode
and leaves the one-shot contract untouched.

## Frames

A frame is one JSON envelope followed by a single newline; the answer is one JSON line.

- Blank lines are keep-alives and get no answer.
- A frame longer than the 2 MiB request budget is refused with `OUTPUT_LIMIT` and the stream
  continues.
- When the frame carries `requestId`, the answer echoes it, so a pipelined client can match
  answers to frames. Answers to bare (v0) requests stay byte-identical to the one-shot stream.
- A malformed frame ends that frame only. The stream keeps serving.

## Deadlines

Each frame's own `budget.timeoutMs` is enforced by a watchdog, not by the process. On expiry the
watchdog writes one `TIMEOUT` error frame (phase `execute`, effectState taken from whether the
request may mutate) and then exits `124`. It never writes a second answer: a frame is answered by
exactly one writer, either the worker or the watchdog.

The process exits because `dispatch()` is not thread-cancellable: a deadline cannot stop the file
operation it already started. Exiting nonzero keeps the receipt honest — the client discards the
instance, and the frame reports unknown effects for a mutating call rather than a completion.

## Client (`lib/execution/resident.js`)

`createResident({ spawn, spec })` keeps one process alive and serializes frames on it.

| Situation | Result |
| --- | --- |
| Answer received | `{ exitCode: 0, interrupted: false, value }` |
| Client guard expires (`timeoutMs + graceMs`) | terminate, `{ interrupted: true }` — never a completion |
| Process exited before answering | `{ exitCode }` from the child, plus `deaths` |
| Answer is not JSON / not an object | `invalid: 'json'` or `'shape'`, process reused |
| Consecutive failures above the limit | the same result plus `restartLimit: true` |

## Measured

`native/target/release/dsh-ops-worker.exe`, ten `stat` frames on one small file, node client,
Windows 11:

| Mode | Total | Per frame |
| --- | --- | --- |
| `--serve`, one process | 109 ms | first 57 ms (process start), then 5–7 ms |
| One process per frame | 564 ms | 56 ms each |

In the host, one-shot tool calls measured 470–560 ms, so the expected in-host figure for resident
frames is a few tens of milliseconds once policy resolution, projections and spill are added.

## Wiring

`lib/execution/files.js` and `lib/execution/jobs.js` call `callWorker` in `lib/execution/resident-client.js`
instead of `exchange` directly. The client decides per call:

| Condition | Path |
| --- | --- |
| `residentWorker: "off"` | one process per call, no probe at all |
| Probe says the binary cannot serve frames | one process per call; the answer is cached per binary, so the probe runs once |
| Job command carries a confinement wrapper | one process per call (the argv is rebuilt each time and cannot be reused) |
| Five consecutive frames fail | the pool is closed and the call falls back; the next call probes again |
| Otherwise | one resident process per binary, frames serialized on it |

The pool is keyed by binary path, mtime and size, and closed when the plugin row unloads
(`closeResidents` via `root.effect`). A frame that outlives its budget is answered in band with
`TIMEOUT` and the process is retired, so the next call never writes into a dying pipe.

## Payloads

| Target | Worker payload | Frame protocol |
| --- | --- | --- |
| win32-x64 | built on this host from this checkout (sha256 `9d0976fe…4a16`, rustc 1.96.0, MSVC 14.44.35207, Windows SDK 10.0.26100 libs) | yes |
| linux-x64, darwin-arm64, darwin-x64 | upstream `0.5.7` prebuilt, accepted for this package version | no |

On a target without the frame protocol the capability probe answers without `serve`, so every call stays one-shot (one process per call): the wiring is inert there rather than broken. Rebuilding those three payloads needs their own toolchains; until then the receipt records where each binary came from.

`test/local/resident-real-binary.test.mjs` pins the agreement that matters most — the win32 payload must be byte-identical to the locally built worker, because a payload that quietly reverted to the pre-frame release would fall back to one-shot calls while every other test still passed.
