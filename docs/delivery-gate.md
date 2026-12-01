# Configured delivery gate

The optional `delivery-gate` section of the single `dsh-ops` row runs a workspace
acceptance script when a turn stops, and steers the model back with the tail of a
failure instead of letting it report success. It is disabled by default: a profile
that installs the bundle and never arms the section registers no listener and no
prompt text.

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
`%ProgramFiles(x86)%\Git\bin\bash.exe`; set it when Git Bash lives elsewhere or a
different shell should run the suite. If no usable bash is found the gate writes
one `disabled:` log line and stays out of the turn — a gate that blocks every turn
on a script that never ran is worse than a gate that is off.

Mechanism: on `agent/turn-stopping` the gate resolves the session workspace, runs
the script once, and reads its exit code. Exit 0 clears the session's failure
budget. A non-zero exit appends a user-role message carrying the last
`tailChars` characters of the output and a "do not deliver yet" instruction, at
most `maxRounds` times per session. Any run, pass or fail, resets after a
successful acceptance. `maxRounds` bounds the steering only: past the budget the
gate keeps running the script and logging the result, and stops asking the model
to retry, so a suite already known to fail cannot loop forever; `0` keeps the
diagnostic run and turns the steering off. Two runs of one turn are separated by
`minGapMs`; runs are never overlapped.

The gate is an addition to a turn, never a replacement for it:

- No workspace (or no script) means no run: the gate never falls back to the host
  process directory.
- A missing interpreter (`ENOENT`), a spawn failure, or an internal error is a
  skip, not a failure.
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
