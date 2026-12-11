# What a call costs

Every tool call pays a fixed cost before it touches your file: the host spawns a process tree for the worker and pipes a request through it. This page records what that floor is, what the plugin adds on top, and how to re-measure it if a number starts to look wrong.

All numbers below were measured on one Windows machine on 2026-12-11 with the resident worker warm. Treat them as orders of magnitude, not guarantees: a cold machine, an antivirus scan, or a different shell can move them.

## The floor

| Call | Time | What dominates |
| --- | --- | --- |
| `ops_stat`, `ops_inspect_local_file` (small file) | 16-21 ms | the host pipe, about 15 ms of it |
| `ops_read_docx` (37 KB) | 16-21 ms | the same pipe; parsing is about 4 ms |
| `ops_glob` over a 271-file directory | 31-46 ms | the walk plus the pipe |
| `ops_grep` over the same directory | 82-103 ms | the walk (67 directory opens) |
| `ops_grep` over a whole checkout (7.5k entries) | ~890 ms | the walk, one open per file |
| `ops_bash` running `echo hi` | 133-138 ms | `bash.exe` starting: a bare `bash -c` costs 121-140 ms |

The plugin itself contributes a few milliseconds of JavaScript and a few more of bookkeeping; the rest is the host and the shell. That is why a bigger win comes from **making fewer calls**, not from making each one faster:

| Shape | Time |
| --- | --- |
| One `read_files` for 9 files | ~137 ms |
| The same 9 files as 9 calls | ~356 ms |

When a task needs several files, pass them as one `read_files` call, and pass `paths` to `glob`/`grep` rather than scanning a tree repeatedly.

## The resident worker

File calls and shell calls each keep one worker process alive between calls (30 minutes idle, see [resident worker](resident-worker.md)). The first call after a restart or after a payload change pays for starting it (about 350-900 ms); every call after that reuses it.

`dsh-ops resident` prints the current state: which channels are on the resident path, how many frames they served, how many calls had to fall back, and how wide the pool grew. A fallback reason other than `busy` means the fast path is unavailable and every call is paying full price again.

## Re-measuring

```bash
# Structural checks first: a wrong answer is worse than a slow one.
node scripts/test-local.mjs
node bin/check-release.mjs

# Deliberately broken code must be caught by the tests.
npm run mutate:gates

# Live state: which channel is resident, how many fallbacks.
node bin/dsh-ops.mjs resident
node bin/dsh-ops.mjs doctor
```

For the plugin's own share, build a fake context (services that answer instantly, a `subprocess.spawn` that returns a canned envelope), call `files.invoke` 200 times and average. Then run the same loop under `node --cpu-prof` and follow `node.parent` upwards: the two largest costs found this way were a snapshot rewritten on every frame and an anchor path re-resolved on every call, and neither showed up as a plugin function in a flat profile.

## Deliberately not done

| Candidate | Gain | Cost |
| --- | --- | --- |
| Batch the usage ledger | 0.4 ms per call | "every call is queryable immediately" is lost |
| Compare prefixes before resolving symlinks | up to 1 ms per call | a symlink into a credential directory is detected one call later |
| Keep a shell alive instead of `bash -c` | 130 ms to single digits | `cd` and environment variables would persist across commands |

The first two are bookkeeping trades; the third changes what a shell call means. None of them are technical blockers.
