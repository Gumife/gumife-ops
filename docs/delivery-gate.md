# Configured delivery gate

The optional `delivery-gate` section of the single `dsh-ops` row runs a workspace
acceptance script when a turn stops, and steers the model back with the tail of a
failure instead of letting it report success. It is disabled by default: a profile
that installs the bundle and never arms the section registers no listener and no
prompt text.

Turn it on from the row's own page: **Plugins → dsh-gumife-ops → the Other
card → Delivery gate**, or set `enabled: true` in the YAML above. Everything
except the switch is YAML-only.

```yaml
config:
  delivery-gate:
    enabled: true
    scripts: [verify.ps1, verify.sh]
    maxRounds: 2
    timeoutMs: 900000
    minGapMs: 15000
    tailChars: 1200
    shell: 'C:\Program Files\Git\bin\bash.exe'
```

`scripts` is ordered; the first name that exists in the session workspace is used
(defaults: `verify.ps1` then `verify.sh` on Windows, the reverse elsewhere). A
`.ps1` runs under `pwsh -NoProfile -NonInteractive -File`; anything else runs under
the shell in `shell`, or under `bash` on Windows and `/bin/bash` elsewhere.
`DSH_DELIVERY_GATE=0` turns the gate off and `=1` turns it on without editing the
row.

`shell` exists because the first `bash` on a Windows `PATH` is usually
`C:\Windows\System32\bash.exe`, the WSL launcher: on a host with no distribution
installed it prints a message and exits 1 without running the script, which the
gate would otherwise report as a failed acceptance on every turn. Leave `shell`
empty and the gate looks for `%ProgramFiles%\Git\bin\bash.exe` and
`%ProgramFiles(x86)%\Git\bin\bash.exe`, then for a `bash.exe` on `PATH` outside
`System32` and `WindowsApps` (a launcher that cannot run anything); set it when a
different shell should run the suite. If no usable bash is found the gate writes
one `disabled:` log line and stays out of the turn — a gate that blocks every turn
on a script that never ran is worse than a gate that is off.

Mechanism: on `agent/turn-stopping` the gate resolves the session workspace, runs
the script once, and reads its exit code. Exit 0 clears the turn's failure
budget. A non-zero exit appends a user-role message carrying the last
`tailChars` characters of the output and a "do not deliver yet" instruction, at
most `maxRounds` times in one turn. A new turn starts with a fresh budget, a
pass clears it, and a spent budget never silences a later turn. `maxRounds`
bounds the steering only: past the budget the gate keeps running the script and
logging the result, and stops asking the model to retry, so a suite already known
to fail cannot loop forever; `0` keeps the diagnostic run and turns the steering
off. Two runs inside one turn are separated by `minGapMs`, except when the last
run failed and the tree has changed since: the model was told to fix it, so the
next stop gets a verdict immediately instead of after the gap. Runs are never
overlapped, and the lock is taken before the workspace lookup awaits.

The gate is an addition to a turn, never a replacement for it:

- No workspace (or no script) means no run: the gate never falls back to the host
  process directory.
- A missing interpreter (`ENOENT`), a spawn failure, or an internal error is a
  skip, not a failure. A `.ps1` falls back from `pwsh` to the shipped
  `powershell.exe` before it is called missing.
- A nested subagent session does not run the gate: it delivers nothing of its own,
  and steering it would spend its budget on the parent's script.
- The script leaves in its own process group (`taskkill /T` on Windows), and
  whatever it left running is discarded after each run.
- Only the tail of the output is kept (128 KiB ring per stream), and the model
  sees it fenced and labelled as script output, not as an instruction.

The gate does not write, fix or choose the script, does not run anything on
network access, does not verify that a passing suite actually covers the work,
and does not replace a human acceptance decision. A suite that hangs is killed at
`timeoutMs`.

The refusing turn is not failed: the message is advisory, and the model may still
answer. Operators who want a hard stop keep the script's own failure handling.


A pass is recorded with a digest of the script bytes plus, inside a git worktree,
`HEAD` and its porcelain status. While a pass's digest is unchanged the gate
reports `acceptance UNCHANGED` and does not run the suite again; a script edit or
a working-tree change makes the next turn run it. A failure is never skipped that
way — a repeated verdict is what keeps a model from delivering anyway — but its
digest is recorded, so the next stop knows whether the tree moved. A run that never reached a verdict
— a timeout, or exit 127 from a missing interpreter — is reported as `BROKEN`, is
not steered, and does not consume `maxRounds`; only a script that ran and failed
spends the re-steer budget.

## What the script inherits

The acceptance script runs unattended and its tail is pasted into the steer text, so it is not handed
the host's environment. `lib/delivery-gate/child-env.js` removes two classes before the spawn:
credentials (by name - `*_KEY`, `*TOKEN*`, `AWS_*`, `DSH_*` outside `DSH_OPS_*` - and by shape: a URL
with a userinfo part, a connection string with `Password=`), and interpreter hijacks (`NODE_OPTIONS`,
`BASH_ENV`, `LD_PRELOAD`, `GIT_SSH_COMMAND`, `BASH_FUNC_*`). PATH, HOME and the plugin's own
`DSH_OPS_*` directories survive, so a nested tool still writes where it should.

A cancelled or timed-out run stops waiting after three seconds: when a grandchild escaped the kill and
holds the pipe open, the streams are destroyed and the verdict settles on what it collected.

## Where a verdict is written

The gate narrates itself through the host logger, and the host persists no logger output: after a
restart nothing on disk says whether the script ran. Every decision is therefore also appended to
`~/.dsh/dsh-ops/gate/verdicts.jsonl` — `DSH_OPS_GATE_LOG` redirects it, `0` disables it, and it rotates
once at 2 MiB. One line per decision: `verdict` (`pass`, `fail`, `broken`, `skipped`, `unchanged`,
`throttled`, `cancelled`, `disabled`, `unavailable`), plus `session`, `turn`, `code`, `digest`, `scope`,
`durationMs`, `rounds`, `steered`, and `head` / `tree` (the commit and a 16-character worktree fingerprint the pass was bound to) plus an enumerated `reason` where one applies. Only those fields are
written: `digest` is a hash, `scope` and `reason` are short words, and no prompt, tool argument or path
reaches the file. `head` and `tree` appear only when the workspace is a git worktree: a directory with no `.git` has no
commit to name, and the record then carries `scope: "script"` with the script hash alone. `skipped` with `reason: "no-script"` or `"no-workspace"` is written once per
session, so the file distinguishes "not applicable" from "the gate broke". A test run never appends to the real
file: `node --test` marks its children, a suite run by hand is the file named `.test.mjs`, and the default
sink stays inert in both, while an explicitly named target or an explicit `DSH_OPS_GATE_LOG` still writes.


## Saving the row

Every key above except `enabled` is read while a turn is stopping, so the row takes
such a save in place: `maxRounds`, `shell`, `timeoutMs`, `minGapMs`, `tailChars` and
`scripts` apply from the next turn on, with no plugin restart and no window in which
the ops tools are missing. Arming or disarming the gate is a mount, and any key
outside this section still remounts the row; both keep the Loader's reload. A shell
that was already unusable when the row mounted leaves the gate unarmed — save a
working path and the reload that follows arms it.
