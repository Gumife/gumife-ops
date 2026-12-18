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

## What it costs

Measured here with three concurrent `sleep 30` commands, which is the bash cap:

| State | Instances | Worker | Electron runner | Private total |
| --- | --- | --- | --- | --- |
| Steady (one file, one bash) | 2 | 12.8 MB working set | 2 x ~60 MB | about 135 MB |
| Burst peak (bash 3 + file 2) | 5 | about 30 MB | 5 x ~60 MB | about 335 MB |

The worker is the small half. Each resident instance also keeps alive the Electron runner the host
spawns for every subprocess (`DeepSeek Harness.exe ... runner.js`, about 59-62 MB private and
about 160 MB working set), and that runner is what dominates the bill. The plugin does not allocate
it, but a resident instance is what holds it once the call that needed it is over. Overflow
instances leave after a quiet five minutes, so a burst does not pin the peak for the session; the
first instance of a channel lives until the idle window closes, and the health snapshot reports
`instances`/`peak` so the peak stays visible after the fact.
## Client (`lib/execution/resident.js`)

`createResident({ spawn, spec })` keeps processes alive and gives each frame one of them. A process
answers strictly in order; when every live process is mid-frame and `maxInstances` allows another,
a new one is started for that frame instead of queueing behind the first. The client uses two
instances for the file channel and three for shell commands, and an extra instance leaves after a
quiet five minutes (`overflowIdleMs`) so the burst does not pin memory for the session.

The single queue this replaced was not a theoretical problem: a background `sleep 12` made an
unrelated `echo` wait the full twelve seconds, because both frames shared one process.

| Situation | Result |
| --- | --- |
| Answer received | `{ exitCode: 0, interrupted: false, value }` |
| Client guard expires (`timeoutMs + graceMs`, clamped to `2^31-1`) | terminate, `{ interrupted: true }` — never a completion |
| Process exited before answering | `{ exitCode }` from the child, plus `deaths` |
| Answer is not JSON / not an object | `invalid: 'json'` or `'shape'`, process reused |
| Every instance is mid-frame and the cap is reached | `{ busy: true }` — the caller takes the host path instead of queueing |
| Consecutive failures above the limit | the same result plus `restartLimit: true` |

A frame with no deadline arms no timer at all: a budget of `0` or less, and the protocol maximum a
background job carries, are both "no deadline" in the caller's vocabulary. `setTimeout` stores its delay
in a signed 32-bit integer, so a delay past `2^31-1` wraps and fires after one millisecond — that is how
every command without a configured timeout once came back `TIMEOUT` before it had started. Cancellation
is still honoured through the frame's `signal`, which retires the process and reports the frame as
interrupted rather than pretending it stopped.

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

## Shell commands (`component: "bash"`)

A `bash -c true` call measured 436 ms, and about 345 ms of that was the host starting a fresh
runner process rather than the command itself, so shell calls use the same resident process as
file calls: `lib/shells/resident-bash.js` sends one frame with `component: "bash"` and the worker
(`native/src/bash.rs`) spawns the command. What is shared is the worker; what is not shared is the
shell — every call starts its own process, so no `cwd`, exported variable or function survives
between calls. The frame carries the argv the host would have used (absolute program plus
arguments), `cwd`, the explicit environment, a per-stream text cap and optional spill paths; the
spill names keep the host shape so the existing retention pass recognises them.

The deadline travels with the frame. A command that outlives it is killed and answered as
`timedout` while the worker stays alive for the next call; a cancelled call is answered as
`cancelled`, which is a different fact and stays distinguishable from a timeout.

Two conditions keep this path off, on purpose:

| Condition | Why |
| --- | --- |
| The mode is not `danger-full-access` | a confined argv is rewritten by the host sandbox, so handing it to the worker would run something else |
| The probe does not report `bash` | an older payload cannot run commands; the call stays one host process per command instead of failing |

If the worker is alive but cannot start the interpreter — measured on Windows when the worker
itself runs inside the ops sandbox job: cygwin fails with
`NtCreateDirectoryObject(\BaseNamedObjects\msys-2.0S5-…): 0xC0000022` — the crash is recognised
as a startup failure rather than a command result, remembered for that binary for ten minutes,
traced as `resident-unsupported`, and the command is re-run through the host one-shot path. The
remembrance decays because the collision belongs to whichever process owned that MSYS named
object: a permanent blacklist turned one bad minute into the slow path for the rest of the host
process (seen 2026-12-12, where a cross-context bash held the object). That is why the path can be
enabled without betting the tool on one host chain: the worst case is the old speed.
## Proving the fast path at mount

Every failure this file lists has the same shape: the fast path stops being used and nothing in a
tool result says so. A detached `spawn` (the service is a class instance, so `this` is undefined)
threw inside the client and was swallowed into "resident unsupported"; a handle without pipes
did the same; a payload predating `--serve` answered one envelope and exited. In each case the
tools kept working, slower, and the only trace was a health snapshot that no one was reading.

So `mountHostSmoke` runs once per mount, against the service the fast path is about to use, and
records four steps:

| Step | What it proves | What a failure usually means |
| --- | --- | --- |
| `spawn` | the service accepts `{ stdin/stdout/stderr: "pipe" }` | the method was called detached, or the host has no subprocess service |
| `pipes` | the handle carries `stdin.write`, `stdout.on`, `stderr.on`, `done.then` | a host build that collects output instead of streaming it |
| `frame` | one real `stat` envelope is answered with a line | the payload predates `--serve`, or the fence refused the probe path |
| `terminate` | `terminate()` settles the process | a leak the operator would otherwise pay for |

The record is written to `~/.dsh/dsh-ops/host-smoke.json` (override or disable with
`DSH_OPS_SMOKE_FILE`), read back by `dsh-ops smoke` and by the doctor's `smoke` check, and
skipped on platforms whose payload carries no `--serve`. It never delays a mount past 20 s, never
throws, and never blocks publishing tools: a broken fast path is a record and a warning, not a
failed row. The binding rule the first step depends on lives in `lib/execution/service-spawner.js`
and is used by both the client and the smoke, so the two cannot drift apart on it.

The deadline is 20 s, not the 8 s the first version used, because the proof runs while the host
is still booting: the first real mount spent 6.4 s inside a frame that takes 5 ms warm - 7.0 s of
an 8 s budget. A deadline a cold start nearly hits reports a failure the next boot would not
have, and a warning that fires on every restart is noise an operator learns to ignore. Every
record carries the `deadlineMs` it ran under, so a slow proof can be told from a failed one.

## When the fast path is not used

A fallback is allowed to be slow; it is not allowed to be invisible. Every call that asks for the
resident path and gets the host one-shot path instead records why, in
`~/.dsh/dsh-ops/resident-health.json` (`DSH_OPS_RESIDENT_HEALTH` names another file, or `off`).
Test processes never write that file.

| Reason | Meaning |
| --- | --- |
| `disabled` | the caller did not offer the resident path at all |
| `config-off` | `residentWorker: off` in the row configuration |
| `probe-failed` | `--capabilities` could not be started or answered nothing usable |
| `capability-off` | the payload is older than the frame protocol, or lacks this channel |
| `restart-limit` | the same worker died repeatedly inside one call; it is closed and the call is retried once |
| `frame-error` | the frame could not be written at all — a client fault, the shape that once disabled this path silently |
| `interpreter-broken` | the worker is alive but cannot start the command interpreter on this host |
| `busy` | every instance on that channel is mid-frame and the cap is reached; the call takes the host path rather than queueing behind a background job |
| `interpreter-crash` | the interpreter crashed at startup (the cygwin `NtCreateDirectoryObject` failure) |

Two readers exist on purpose. The operator reads the counter:

```
$ dsh-ops resident
resident worker health
  snapshot   C:\\Users\\<you>\\.dsh\\dsh-ops\\resident-health.json (written 2026-12-08T12:51:40.363Z, pid 87068)
  file       resident        frames 412, fallbacks 0, instances 1 (peak 2), busy 0
                              spawns 2, deaths 0, timeouts 0, restarts 0
  bash       resident        frames 118, fallbacks 0, instances 1 (peak 2), busy 0
                              spawns 1, deaths 0, timeouts 0, restarts 0
```

`spawns` counts the processes the channel started (a healthy long-lived channel stays at one),
`deaths` the processes that went away without being retired — mid-frame or between calls, either
way the next frame pays for a new process — `aborts` the frames a caller cancelled, `timeouts`
the frames the pool's own budget ran out on, and `restarts` the calls that gave up after five
consecutive failures and took the host path.

`aborts` is the number that moves in practice: the frame budget is the caller's timeout plus six
seconds (5 s frame grace, 1 s write grace), so a tool-level timeout cancels first and shows up as a
cancellation. `timeouts` only moves when nothing is left to cancel — a real command that outlives
its own budget with no caller watching.

The counters outlive the pool that produced them: when the client drops a pool (restart limit, or a
frame that could not be written) its numbers are folded into the channel's running total first, so
the rebuild that follows says `restarts 1` instead of zeroes from a fresh pool. Those four
numbers live in the pool already; before this line they had no reader, so a channel that rebuilt its
worker every few calls looked exactly like a healthy one. Zero is the reading to expect.

`instances` is how many worker processes that channel holds right now, `peak` the widest the pool
ever grew inside this host process, and `busy` how many calls found the cap reached (each of those
took the host path). They are written with the same five-second window as the frames, so a burst
leaves a number behind even after the extra instance has been reclaimed — otherwise a queue that
came back would look exactly like a fast path.

`dsh-ops resident --json` prints the same snapshot raw, and `dsh-ops resident bogus` exits 2 with the
usage line. A fallback is written the moment it happens; a served frame rewrites the file at most
every five seconds, because a frame is the hot path and diagnostics must not become I/O. A channel
with fallbacks keeps the count and the last reason, so "it was fast yesterday" is a fact you can read
rather than a guess. The model reads the result instead: a bash value that
fell back carries

```
resident: { path: 'one-shot', reason: 'busy' }
```

and a served resident command carries no `resident` key at all, so the common case stays unchanged.

## Trace (off by default)

`lib/execution/spawn-trace.js` records one line per spawn the resident client could not
avoid: timing for the one-shot exchange (`spawnMs`, `waitMs`, exit code) and the reasons a
channel fell back (`probe-error`, `no-serve`, `capability-off`, `resident-frame-error`,
`resident-unsupported`). It is the file to read when a channel is slower than it should be
and `dsh-ops resident` already says `resident`.

The parent shell records its frames in the same file (`kind: "bash-frame"`): `argv0`, `chars`, a
masked `head` of the command (at most 120 characters). Four credential shapes are masked before the
line reaches disk: a `NAME=value` assignment whose name looks like a credential (including a bare
`PASSWORD=` or `KEY=`), an `Authorization:` header value, credentials inside a URL
(`scheme://user:pass@host`), and a credential-named flag value (`--token X`). Everything else
stays readable. The record also carries `ms`, `exit`, `outBytes`, `errBytes`, and `died` / `timedOut` /
`cancelled` when they apply. That record is the one to read when every command answers exit 1 with no
output: a frame like that looks exactly like a command that failed on its own, so `dsh-ops resident`
will still say the channel is fine.

Arm it either way:

- `DSH_OPS_SPAWN_TRACE=1` for a one-off process;
- an empty marker file (`~/.dsh/dsh-ops/spawn-trace.on`) for a host that is already running.

Records land in `~/.dsh/dsh-ops/spawn-trace.jsonl` (`DSH_OPS_SPAWN_TRACE_FILE` overrides).
A trace file is evidence, not a log: at 512 KB the current file is renamed to
`spawn-trace.jsonl.1` (replacing the previous generation) and appending continues in a fresh
file, so a marker nobody remembers to remove cannot grow without bound. Tracing costs one
`existsSync` per spawn when it is off, and any trace failure is swallowed — measuring must
never fail the call it measures.
## Payloads

| Target | Worker payload | Frame protocol |
| --- | --- | --- |
| win32-x64 | built on this host from this checkout (sha256 `db3af681…e8c`, rustc 1.96.0, MSVC 14.44.35207, Windows SDK 10.0.26100 libs); rebuilt for the `bash` component, the scan path and the one-syscall open the walk already vouches for | yes |
| linux-x64, darwin-arm64, darwin-x64 | upstream `0.5.7` prebuilt, accepted for this package version | no |

On a target without the frame protocol the capability probe answers without `serve`, so every call stays one-shot (one process per call): the wiring is inert there rather than broken. Rebuilding those three payloads needs their own toolchains; until then the receipt records where each binary came from.

This checkout targets Windows. The frame protocol, the `bash` component and the idle window are built, measured and pinned there; on linux-x64, darwin-arm64 and darwin-x64 the payloads stay upstream prebuilt and every call is one-shot. That is a decision for this fork rather than pending work — a fork that only ever runs on one machine does not pay for three more toolchains, and the wiring is inert instead of wrong where the payload cannot serve frames.

`test/local/resident-real-binary.test.mjs` pins the agreement that matters most — the win32 payload must be byte-identical to the locally built worker, because a payload that quietly reverted to the pre-frame release would fall back to one-shot calls while every other test still passed.

## Rebuilding the Windows worker

`runtime/win32-x64/dsh-ops-worker.exe` is built from this checkout, not downloaded, and the recipe
lives in `scripts/build-native-worker.sh`. It needs two things outside the repository:

- a Rust toolchain for `x86_64-pc-windows-msvc` (the shipped payload was built with rustc 1.96.0),
- the MSVC C++ tools plus the Windows SDK **libraries** — only `um/x64` and `ucrt/x64` are needed to
  link, not the headers or the SDK installer.

On this machine they sit at `E:/VS/BuildTools` (MSVC 14.44.35207) and `E:/VS/sdk-libs` (SDK
10.0.26100 um libs plus 10.0.22621 ucrt libs, unpacked with `msiexec /a` from the MSI payloads that
were already in `C:\ProgramData\Package Cache`). Point the script elsewhere with
`DSH_OPS_MSVC_ROOT` and `DSH_OPS_SDK_LIBS`.

```
bash scripts/build-native-worker.sh
```

It picks the newest MSVC version and SDK lib version it finds, then prints the size and SHA-256 of
`native/target/release/dsh-ops-worker.exe`. Under the DSH file sandbox the linker cannot write to
`%TEMP%` (`LINK : fatal error LNK1104: cannot open file '...\Temp\lnk{...}.tmp'`), so the script
probes for a writable temp directory and otherwise links into `native/target/build-tmp`.

Before shipping a rebuilt binary, check it speaks the same protocol:

```
./native/target/release/dsh-ops-worker.exe --capabilities < /dev/null
# {"bash":true,"protocol":1,"serve":true,"version":"0.5.4","worker":"dsh-ops-worker"}
echo -n '' | ./native/target/release/dsh-ops-worker.exe; echo $?   # INVALID_ARGUMENT envelope, exit 0
```

**The build is not bit-reproducible across runs.** A clean rebuild on the same host, same sources,
same rustc and same linker produced the same 4,402,176 bytes but SHA-256 `9bf80f95…` instead of the
shipped `f6019d64…`, so `runtime/win32-x64/provenance.json` records the hash of the binary that is
actually in the tree — after replacing it, update `sha256` and `staged_at` there, run
`node scripts/test-local.mjs` and `node bin/check-release.mjs`, and restart the host, because the
resident worker is discovered per binary hash and a stale hash keeps the old process.

### Installing the payload without lying about it

A receipt that names a hash the payload does not have is worse than a missing payload: the doctor
check reads the receipt, so every gate run passes while `ops_*` fails at the first call. That
happened on 2026-12-12 — `runtime/win32-x64/dsh-ops-worker.exe` was absent while
`provenance.json` still named `db3af68183ec…`, and nothing failed until a turn stop ran the
acceptance script. The copy step was manual, so it could be skipped without a trace.

```console
bash scripts/build-native-worker.sh install
```

`install` builds (skip with `DSH_OPS_SKIP_BUILD=1`), replaces `runtime/win32-x64/dsh-ops-worker.exe`
and then proves three things: the file it just wrote exists, the copy has the hash of the build it
came from, and `provenance.json` names that same hash. On a mismatch it **puts the previous payload
back** and exits non-zero, so the tree is never left in the state that hid the problem. Exit codes:
`3` receipt disagrees, `4` the target cannot be written (a resident worker holds it — `taskkill /IM
dsh-ops-worker.exe /F`), `5` the copy landed with a different hash, `6` no receipt at all.

`DSH_OPS_PROVENANCE=<file>` points the check at another receipt; the suite uses that to exercise the
failure paths without touching the real one.