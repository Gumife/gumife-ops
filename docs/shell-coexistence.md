# Bash and PowerShell coexistence

中文：[Bash 与 PowerShell 共存](Bash与PowerShell共存.md).

`ops_bash` is an independent Bash command tool. On Windows it runs through a local bash chosen by the plugin (see [Which bash Windows runs](#which-bash-windows-runs)) — never Linux, WSL or PowerShell. OPS does not rewrite the host OS. Built-in presets hide host PowerShell by default only while their Bash replacement is callable.

## Defaults and explicit choices

- Built-in presets enable Bash and default `hidePwsh` to true. Custom presets still default `hidePwsh` to false; file-tool `replaceOfficial` does not imply shell hiding.
- `global.hidePwsh` remains true by default, but is only an allow gate. Hiding `pwsh` and `pwsh_persistent` requires enabled preset hiding, the global gate, a callable Bash tool in that Windows agent, and no active pwsh7 link.
- Previously saved explicit `hidePwsh: false` or `true` is respected, not silently migrated. An explicit global false vetoes hiding. When Bash is missing or cannot be published under the current authority/services, official PowerShell stays available as fallback, and the prompt states that the slot is unavailable, quoting the resolution `source` and `detail` (which carries the deployment remedy) instead of leaving an empty section that reads as "this deployment has no Bash".
- `other.pwsh7Link` keeps official `pwsh` visible for `dsh-win-pwsh7` to manage its version. An unsaved link still follows existing companion detection; explicit on/off wins. Coexistence does not require the companion. OPS does not modify third-party plugins, bundle order or profiles.

## Prompt and execution contracts

OPS registers its own `dsh-ops:tool-bash:<consumer>` section at the Bash order, rendered only for agents that can actually call the tool. It never registers or overrides `tool:pwsh`; the PowerShell schema and guidance remain host-owned. Reload, disabling and disposal clean up OPS tools and sections without rewriting the shared registry or leaking into other agents.

Bash uses Bash quoting, `$VAR`, `$(command)`, redirection and pipelines. Each call is a fresh non-login shell without persistent shell state. Provide exactly one of `command` or `script_path`, the latter naming an existing Bash script. Relative `workdir` uses the current session directory. On Windows use `D:/repo` or `/d/repo`; drive-less `/tmp` or `/` is not a Windows `workdir`. Inside commands use MSYS paths and quote spaces.

The host session sandbox and approval remain authoritative; switching shells cannot bypass denial. `description` is required. Check `kind` first: `foreground` includes `status`, possibly null `exitCode`, stdout/stderr and failure `code/effectState/retry`; `background` / `promoted` includes `jobId`, not completion. Background parameters exist only with host jobs; use `job_output` to collect and `job_kill` to stop. Without jobs, the foreground deadline stops the command. Output is bounded; truncation and spill paths do not mean completeness. A missing exit code is not success; inspect postconditions before repeating unknown effects. No PowerShell exit marker is fabricated.

Regression tests use real Cordis tools/systemPrompt registration, assembly and Bash subprocess execution, plus a pinned third-party bridge (source and MIT license in `test/fixtures/shell-slot-pwsh7/README.md`). This is not a guarantee for all future companion versions. No real Desktop/Web/profile is modified or deployed.

## Which bash Windows runs

Resolution on Windows never consults the ambient `PATH`: an explicit `bashPath` that names a
spawnable file wins and stays authoritative (an unusable value fails closed rather than falling
through), otherwise the plugin runs its own pinned payload at `runtime/win32-x64/niubash`. A Git Bash
or MSYS install on the machine is invisible to that ladder, so a deployment stays explicit about
which shell its agents get. `dsh-ops ladder` prints the resolved file and `source`.

The bundled payload is Niubash 1.5.0 — a bash-compatible engine plus its own WinuxCmd coreutils,
pinned by `runtime/win32-x64/niubash/provenance.json`. It is the one bash a Windows install is
guaranteed to have, which is what the 100 MB buys. Two gaps matter for agent work:

- **Two features write under the Windows `TEMP`/`TMP` variables** — process substitution and
  `sort` — and the payload ignores `TMPDIR`. It builds `/dev/fd/N` there for `<( … )`, and its `sort`
  always goes through a temp file. With a writable `TEMP` both behave like GNU tools: `grep hi <(echo hi)`,
  `diff <(a) <(b)`, `wc -l <(…)` and `sort <(…)` all work. With an unusable one — the common sandbox
  case where `TEMP` is a POSIX path such as `/tmp` — `<( … )` fails with
  `/dev/fd/63: No such file or directory` and `sort` prints `cannot create temporary file`, both on
  two lines of input. Check `TEMP` first when a script fails that way; Git Bash is unaffected because
  its GNU `sort` sorts small input in memory.

Measured on one machine (ten runs each): start-up 120 ms (bundled) versus 140 ms (Git Bash); resident
private memory 2.0 MB versus 1.4–6.1 MB. Everything else probed behaves the same: `set -euo
pipefail`, functions and `local`, `[[ ]]`, `shopt`, `readarray`, `printf -v`, here-documents,
here-strings, `exec` on a file descriptor, `find -printf`, `stat -c`, `readlink -f`, `sed -E`,
`grep -P`, `sha256sum`, `tar`, and `git` (the payload carries niu-git built from the git-for-windows
source).
