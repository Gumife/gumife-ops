<p align="center">
  <img src="docs/assets/readme/dsh-ops-header.svg" alt="dsh-ops header" width="640">
</p>

<p align="center">
  <strong>English</strong> | <a href="README.md">中文</a>
</p>

<p align="center">
  <a href="https://github.com/T-Auto/dsh-ops"><img alt="upstream" src="https://img.shields.io/badge/upstream-T--Auto%2Fdsh--ops-6c5ce7?style=flat-square"></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-4b6fff?style=flat-square"></a>
</p>

# dsh-ops-local

**This is a self-use fork of [`dsh-ops`](https://github.com/T-Auto/dsh-ops), not the upstream repository.** The bounded, compact, auditable tool surface and its trade-offs belong upstream. This repository keeps that design, changes it for one person's use, runs it through a `link:` install in a local profile, and publishes nothing to npm.

## What this fork is

- **Shape**: package `dsh-ops-local`, version `0.6.0-local.3`. No packaged distribution; `link:` is the only install path.
- **Upstream**: `upstream` names `T-Auto/dsh-ops` with push disabled (`no_push`), so nothing flows back; `main` is this fork's full history.
- **Where it differs**: fork decisions live in one seam file, `lib/local/profile.js` — retired presets and components, switches kept off the page, the executor ladder, policy functions. Behavioural differences are recorded one by one in [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md).
- **Default executor**: on Windows the bundled Niubash payload is taken first, and a missing payload fails loudly instead of falling back to MSYS; only an explicitly saved `bashPath` outranks it. The settings page lists both rungs.
- **Change discipline**: 287 files under `lib/`, 190 under `native/**/*.rs`, 307 under `test/`, `bin/` and `scripts/` — 784 files read line by line, with three ledgers and five gate scripts whose job is that a later change cannot degrade silently. Workflow: [docs/MAINTENANCE.md](docs/MAINTENANCE.md).
- **Verification boundary**: verified on this machine (Windows x64) only. Cross-platform code that was never exercised is marked "not verified" in the ledgers and the report. No benchmark scores are published.
- **Upstream material**: the two benchmark screenshots in the upstream README do not belong to this repository and `bench/` does not ship, so nothing here reproduces them.

## Upstream capability

The sections below come from upstream and describe **upstream**; the section above states how this fork differs.

OPS adds bounded file and document tools to DSH. Native mode returns compact, line-numbered text;
PTC code receives typed Outcome values from the same one-shot Rust worker. Host integration is
strict TypeScript, compiled to the existing JavaScript package paths.

Supported: Windows x64, Linux x64, and macOS 13+ on Apple Silicon or Intel
(`darwin-arm64`, `darwin-x64`). See [macOS](docs/macos.md).

> [!IMPORTANT]
> This branch is the **0.5.0 candidate**, not a published release: configuration now uses one
> `dsh-ops` row. Commands using `@latest` below select the published package; build and pack this
> checkout to evaluate the candidate. See the [changelog](docs/CHANGELOG.md).

- The single row enables the four built-in preset consumers: Standard and Cordis publish resident
  Native file tools, PTC publishes typed APIs, and Minimal has no resident file baseline.
  Batch-call guidance (`batchingGuidance`, on by default for Standard, PTC and Cordis) delivers the
  English lesson from `prompts/batching-guidance.md` once per session. **This fork decides "already
  taught" by reading the session surface** instead of an in-process latch: the lesson is durable
  `user/message` history, so a host restart cannot re-deliver it, and when billion-context folds the
  range holding it the lesson is re-delivered once (read from the `blocks` table of
  `$BILI_SESSIONS_DIR/index.db`, read-only, 60 s cache, any failure counts as "not folded"). Short
  `additionalContexts` notices then fire for a root `run_code` program breaking the
  `bypass`/`plan`/`shape` categories — once per category per session, keyed by session so a
  detach/re-attach cannot reset the latch; compliance does not re-arm it, and a notice is spent only
  after the host accepted it. Every latch decision goes to `<DSH_HOME>/dsh-ops/latch/latch.jsonl`
  (`DSH_OPS_LATCH_LOG` redirects or disables it). The time tiers and reminder semantics live in a
  resident system-prompt section, not in the lesson, so compaction cannot drop them. Native discovery and typed SDK loading are independently
  configured. Advanced selections activate in the owning agent's next provider request, never by
  executing a discovery action.
- The PTC SDK catalogue has 18 APIs: 15 file/document tools, batch, result references and its loader.
  Only the configured resident or selected APIs are exposed. Native and PTC use separate outputs.
- Discover bounded CSV/TSV, DOCX main-body paragraphs and a restricted PDF text layer. Binary DOC,
  OCR, general PDF rendering, web search and HTML crawling are not implemented. Read the
  [document-format limits](docs/native-kernel.md) before choosing a reader.
- One native-switch configuration page controls built-in and explicitly listed custom consumers.
  Global switches gate per-preset choices without losing saved intent. Residency, dynamic loading,
  Bash, file replacement and Windows host-PowerShell hiding are independently controlled; panel
  capture and TUI start off. Custom presets use the same assembler as built-ins, while unlisted
  presets remain unchanged. Move legacy row overrides into the single row; the Compatibility row
  is removed. See [settings](docs/configuration-reference.md) and [architecture](docs/internal-architecture.md).
- Built-in preset consumers are enabled by default. **This fork (`Gumife/dsh-ops-local`) keeps
  the Niubash payload but does not use it by default**: the bundled `runtime/win32-x64/niubash/`
  tree (108 MB) is present and validates as `compatible: true`, while the Bash executor is the
  system Git for Windows install pinned per preset as `bashPath` (`minimal`/`standard`/`ptc`/
  `cordis`) and the settings page offers the Git Bash/MSYS choice only. Keeping the payload avoids
  depending on a local Git install and leaves a working path if a Git for Windows upgrade replaces
  `msys-2.0.dll`. The **Bash executor** card therefore only selects the Git Bash/MSYS executable
  you scan or type in (saved as `bashPath`). Linux/macOS use the distribution's own
  Bash, overridable with `config.bashPath`. `dsh-ops bash-runtime install` remains the path for
  installing, repairing and selecting a managed copy. PowerShell stays host-managed; its upgrade
  command previews the standard installation and requires `--yes` to execute.

OPS publishes its own scoped tools and optional routing guidance; it does not rewrite the shared
tool registry. Permissions and cancellation are checked per call. Windows restricted Bash retains
its documented partial enforcement and runtime-compatibility limits.

Historical token-saving claims are not evidence that this candidate meets its release gates.
The name “ops” means general operations, not an operations/SRE product.

## What it does, what it solves, what it measures

**What it does.** OPS adds a bounded, compact, auditable file and execution surface to DSH. Native mode
publishes 16 file/document tools returning line-numbered compact text; PTC mode exposes the same Rust
worker as typed APIs to `run_code` (with `ops_batch` and an on-demand loader); `ops_bash` provides the
Bash executor and background jobs. Two prompt surfaces come with it: the first-request batching lesson
(enters history) and a resident system-prompt section (re-rendered per request, never in history).

**What it solves.**

| Pain | Handling |
| --- | --- |
| Resident tool schemas eat context | Dynamic tool directory plus `ops_load_sdk`: only `ops_inspect_local_file` and `ops_load_sdk` stay resident, the rest load by name |
| One tool call per round trip | The batching lesson asks for several calls in one `run_code` program; `ops_batch` does many file operations at once |
| Error loops | Structured Outcomes (code plus next action), compact line-numbered results |
| Blind waiting | 30 s of foreground then a background job; a standalone `sleep` or `run_code` timer of 5 s or more is refused with an alternative |
| Prompts lost to compaction or re-injected | The resident section cannot be compacted; the lesson is deduplicated against the session surface and re-delivered once when folded |

**What it measures (local, reproducible, not estimated).**

| Metric | Value | How |
| --- | --- | --- |
| Schema cost of the tool surface | 3,307 characters ≈ 830 tokens resident; 54,679 characters ≈ 13.7k tokens for all 20 | The plugin's own `capabilitySchemaChars()`, asserted against the serialised catalogue in `test/local/loadsdk-cost.test.mjs` |
| Size of the first-request lesson | 2,624 characters ≈ 656 tokens | `loadFirstRequestGuidance().length` |
| Repeated lessons | 45 deliveries of the same lesson in one session before the fix (7,782-character version, ≈350k characters); one per session now | 45 byte-identical step-tail messages in that log; 0 re-deliveries across four restarts after the fix |
| Shape notices | The `plan` category spoke seven times in one session before the fix; once now | Log seq 1404/1511/1799/1880/2129/2152/2735 versus one after |
| Foreground waiting | A 35-second command returns at 30.0 s as a background job (previously ran the full 35.4 s) | `kind: promoted, timeoutMs: 30000`, command not killed |
| Standalone `sleep` | `sleep 40` is refused immediately instead of waiting 40 s | The refusal names `job_output({jobId, wait: true})` |

**What is not proven.** This branch has no end-to-end equal-task token comparison. The upstream
`docs/ptc-cost.md` says the same about the PTC enhancement: nested calls already resolve locally in PTC,
so batching saves audit and recovery effort rather than necessarily tokens. The figures above are static
measurements and log counts, not benchmark scores.

## Install, update and uninstall

### Official plugin marketplace

In the target DSH application's plugin marketplace, enter the npm package name **`dsh-ops`**, choose a custom registry and enter `https://mirrors.huaweicloud.com/repository/npm/`, install, then enable it. Installing through npmmirror is currently not recommended — it has bugs.

Of course, if you are sure you can reach the official npm registry, pick the official registry; if you are not sure, follow the steps above.

![Choose a custom registry in the plugin marketplace and enter the Huawei Cloud npm mirror](docs/assets/marketplace-huaweicloud-mirror.png)

### One-command npm installation

#### Installation

```console
npx --yes dsh-ops@latest install --profile desktop
npx --yes dsh-ops@latest install --profile web
npx --yes dsh-ops@latest install --profile tui
```

An explicit target profile is required. `tui` maps to the **dsh-TUI product's `dsh-tui` profile**, not the old `tui` directory. Initialize the target application first. This entry point delegates installation to the official DSH CLI rather than implementing a separate profile lock and rollback logic.

Desktop must use the CLI bundled with the desktop application; the default auto-detected path is `%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd`. For another installation location, add `--dsh-cli "<installation>\resources\runtime\cli\bin\dsh.cmd"`. Web/TUI require an available DSH CLI, which can also be specified explicitly.

Add `--dry-run` to an install or uninstall command to preview it. The preview resolves the CLI from its path or `PATH` (`PATHEXT` on Windows), checks the file, POSIX execute permission and any Node CLI entry point, and applies the same Windows command-script path checks as execution. A failed check returns a nonzero exit code. The preview prints the plan without starting the CLI or changing the profile. Success covers these static checks; it does not establish the program's identity, version, profile compatibility or eventual installation result.

You can also use the official commands directly:

```console
dsh plugin --profile web add dsh-ops
dsh plugin --profile dsh-tui add dsh-ops
"<desktop installation>\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add dsh-ops
```

A regular DSH CLI cannot manage the reserved `desktop` profile; do not confuse it with the desktop app's own entry point.

Install the published registry package or a fully built and packed source tarball.
Direct `git+https` installation and unbuilt source checkouts lack the complete runtime; see
[installing from Git is not a supported channel](docs/upgrading.md#installing-from-git-is-not-a-supported-channel).

#### Update

The 0.5 series supports DSH **from 0.2.2-rc.1**, not 0.2.0/0.2.1 or earlier 0.2.2 previews. The DSH adapter remains; integration uses the native 0.2.2 tool-admission and executor APIs. See
[host versions and display metadata](docs/usage.md#host-compatibility-and-display-metadata)
for component icon exports, profile refresh and config/schema checks.

Re-run the same `npx --yes dsh-ops@latest install --profile ...`, or use the official CLI `add dsh-ops@latest`. Reload when the app asks; restart the app when replacing code that is already loaded.

#### Uninstall and status

```console
npx --yes dsh-ops@latest status --profile desktop
npx --yes dsh-ops@latest uninstall --profile desktop
```

Replace `desktop` with `web` or `tui` as needed. You can also uninstall from the marketplace, or run the official `dsh plugin --profile ... remove dsh-ops`. Profile uninstall removes plugin dependency references, including the optional Windows Bash payload. Remove separately provisioned Bash with `dsh-ops bash-runtime remove --yes`; this does not delete the system shell, copies in other profiles, or the package manager's shared cache.

Old files explicitly provisioned by earlier versions under `<DSH_HOME>/dsh-ops/` (provisioned shells, and the FastCtx runtime earlier versions could provision) need separate cleanup: `npx --yes dsh-ops@latest uninstall --yes`. The `~/.fastctx/` state left by the removed background component is not deleted by default; add `--purge-fastctx` when needed.

The former `dsh-ops/background` component (FastCtx background jobs) has been removed. A profile that still has its row keeps loading: the row publishes nothing and logs one warning, and can be deleted.

## Local branch state (`Gumife/dsh-ops-local`)

This checkout is not the published `dsh-ops` package: the name is `dsh-ops-local`, the version is
`0.6.0-local.3`, and it is mounted as `link:E:/deepseek-workspace/dsh-ops-local` in the `desktop`
profile. The source is the running code — restart the host after editing it.

### Tool surface (live row configuration)

`minimal`, `standard`, `ptc` and `cordis` presets are all enabled; `standard`, `ptc` and `cordis`
also set `residentTools: true` (`minimal` serves from the dynamic surface and keeps nothing resident).
The `unrestricted` preset is `profile: native` with `replaceOfficial: true`. `global.bash` is on,
`hidePwsh` off (host PowerShell stays), `hideOfficialTools` and `dynamicTools` on. `discovery` and
`resultCache` (`maxAgeMs: 3600000`, `sweepEnabled: true`) are on; `panel`, `tui`, `download-guard`
and `disk.retention` are off; `delivery-gate` is **on** (`enabled: true` since 2026-11-29 — the Other
card on the settings page, or YAML; see [Delivery gate](docs/delivery-gate.md)). All four presets pin
`bashPath` to `C:\Program Files\Git\bin\bash.exe`.

Published surface: 16 native file/document tools plus `ops_bash`, `ops_batch`, `ops_load_sdk` and
`ops_discover_tools` — 20 tools in total. The Niubash 1.5.0 payload (`runtime/win32-x64/niubash/`,
103,564,620 bytes ≈ 99 MiB measured locally) still ships but is not used by default; see the preset note above.

### Upstreams and borrowed implementations

This checkout combines **five sources** rather than forking one. The first is a real upstream whose code can be merged; 2–5 only lent mechanisms — no code is merged from them and none of them is installed.

| # | Source | Repository | What came from it | Record |
| --- | --- | --- | --- | --- |
| 1 | dsh-ops (main upstream) | [T-Auto/dsh-ops](https://github.com/T-Auto/dsh-ops) | The fork baseline; six patches cherry-picked from 0.5.5/0.5.6/0.5.7 | `FORK-NOTES.md` sections 35/47/49 |
| 2 | Deep PTC | [lishize20040802-rgb/dsh-deep-ptc-mode](https://github.com/lishize20040802-rgb/dsh-deep-ptc-mode) | Refusing long `sleep` calls (≥5 s), resident prompt wording — items A1–A8 | `FORK-NOTES.md` section 36 |
| 3 | claude-preset | [killher1/dsh-claude-preset](https://github.com/killher1/dsh-claude-preset) | Global-rule ideas ("Turns are the cost" and similar) | borrow-list document |
| 4 | dsh-flash-presets | [LarryE135/dsh-flash-presets](https://github.com/LarryE135/dsh-flash-presets) | The delivery gate `lib/delivery-gate.js` (the 0.3.4 version) | `FORK-NOTES.md` section 48 |
| 5 | dsh-live-compact | [Tranquillitatis-Lab/dsh-live-compact](https://github.com/Tranquillitatis-Lab/dsh-live-compact) | Comparison only: "do not install, copy the mechanism" | comparison document |

Note: item A3 (the quote check) in row 2 was rechecked on 2026-12-07 and is **written here, not taken from
deep-ptc**: the v2.7.8 sources contain no such mechanism. See the correction at the end of `FORK-NOTES.md`
section 36 and `dsh-ops-local-review/REFERENCE-REVIEW-20261207.md`.

The list comes from a 2026-11-27 conversation ("four plugins plus the main upstream"); the sweep record, the per-repo recheck commands and the latest measurement live in [`docs/upstream-watch.md`](docs/upstream-watch.md) (latest 2026-12-07). Read that sweep first: 2–5 are inspiration only, their commits are not a to-do list, and none of their code is merged here.

### Behavioural deltas from upstream

Committed earlier: four upstream issues closed in the local JS layer (#973 #909 #1045 #871), plus
#954, #976, the #794 step-admission ledger, the `lib/local/` and client seams, and the contract audit
with failure receipts — recorded in `FORK-NOTES.md` sections 32–35.

Added in this round (2026-11-24), each with a test:

1. The first-request lesson is delivered once per session, decided by the session surface rather than
   an in-process latch — `lib/ptc/lesson-latch.js`, `lib/publication/ptc.js`.
2. When billion-context folds the range holding the lesson it is re-delivered once, capped per seq —
   `lib/ptc/compression-fold.js`.
3. Latch decisions are written as JSONL: `teach`/`latch`/`reteach`/`fold`/`skip` with seq, ranges
   and query cost — `lib/ptc/latch-log.js`.
4. Time tiers (<5 / 5–20 / >20 minutes) and reminder semantics moved to a resident system-prompt
   section — `lib/ptc/standing-guidance.js`; the lesson no longer carries them.
5. A standalone `sleep` of 5 s or longer is refused, with `job_output({jobId, wait: true})` and
   `run_in_background` offered instead — `lib/shells/job-wait-guidance.js`.
6. A `run_code` timer (`setTimeout`/`setInterval`/`Atomics.wait`) of 5 s or longer is refused the same
   way; comments and string literals are masked first, and spans that cannot be read are allowed —
   `lib/shells/program-pause-guard.js`.
7. `ops_bash` waits 30 s in the foreground (was 120 s) and then hands the command to a background job
   without killing it — `lib/shells/constants.js`, `lib/shells/host-tool.js`.
8. Shape notices are latched per session, so a detach/re-attach no longer resets them (the `plan`
   category used to speak seven times in one session); before the first verdict the latch reads the
   session surface back, so a restarted process does not repeat a notice the history already carries;
   a program whose only dispatches are terminal tools (`present` / `todo_write` / `ask_user_question`)
   no longer counts as a shape miss — `lib/ptc/batching-guidance.js`.
9. Tool-surface computation is memoised per epoch: one view rebuild per scope, invalidated on
   `internal/dispatch` (upstream #1050 rebuilt the whole table on every call) —
   `lib/publication/registrar.js`.
10. The lesson and shape notices are offered only on a step that actually publishes `run_code`; a
    failed probe offers nothing, and a latched session probes the fold at most once per turn
    (upstream #1045/#1046) — `lib/publication/ptc.js`.
11. `engines.dsh` and the DSH peer widen to `>=0.2.2-rc.1 <0.3.0-0`; `<0.2.3-0` excluded the whole
    0.2.3 line on a host running a 0.2.3 prerelease (upstream #1056) — `package.json`.
12. Quote check: a resident section asks for the original words, and `todo_write` is blocked when a
    quoted span cannot be found in the session surface; an unreadable surface allows the call —
    `lib/ptc/quote-check.js`.
13. `presets/ops-ptc.patch.yml` is derived from the installed host preset instead of being hand-kept,
    `presets/ops-ptc.compatibility.json` records the source sha256 and the upstream version, and
    `npm run preset:check` reports drift (skipped when no host bundle is present) —
    `lib/presets/preset-sync.js`, `scripts/sync-preset-ops-ptc.mjs`, `scripts/check-preset-drift.mjs`.
    Note: this fork retires that preset (`RETIRED_MODES` / `RETIRED_COMPONENTS`
    list it, `REGISTER_RETIRED_PRESETS = false`, and `cordis.patch.yml` has no such section), so the
    file is never loaded by default and deriving and checking only matter on opt-in.

### Newer batches (2026-11-25 to 2026-12-02)

After the thirteen items above, two more review passes landed (a full second pass and a
change-the-angle third pass); they are recorded in `FORK-NOTES.md` sections 36–99. Ten the user can
feel:

| # | Behaviour | Where | Test |
| --- | --- | --- | --- |
| 14 | Delivery gate (local-only component): one re-steer at the end of a failed turn, a cap on consecutive failures, and **an interrupted turn spends no budget**; value keys (`maxRounds`/`shell`/`timeoutMs`/`minGapMs`/`tailChars`/`scripts`) are adopted live on save, while `enabled` still reloads the row | `lib/delivery-gate/*`, `lib/components/delivery-gate/index.js` | `delivery-gate.test.mjs` |
| 15 | Load verification and the publication gate share one receipt verdict: `linux-x64`/`darwin-x64` workers are no longer blocked by a strict version compare, and WSL read-only delegation stops failing silently | `lib/execution/runtime.js`, `lib/execution/provenance.js` | `runtime-provenance.test.mjs` |
| 16 | An ordinary command failure (exit 1) is no longer reported as a sandbox runtime failure, and no longer points the next step at changing the sandbox | `lib/shells/session-execution.js` | `shell-outcome-truth.test.mjs` |
| 17 | Background jobs record the real exit: `exit 1` and a sandbox denial both read `failed`, never `completed` | `lib/shells/jobs.js` | `shell-outcome-truth.test.mjs` |
| 18 | One failed attachment no longer takes down agent creation (the host dispatches `agent/created` serially, so a throwing listener stops the agent from being built at all) | `lib/publication/ptc.js`, `lib/publication/native.js` | `publication-attach-contains.test.mjs` |
| 19 | An unrecoverable bash runtime failure lifts the tool mask instead of hiding the official tools for good | `lib/bash-ipc.js`, `lib/publication/replacements.js` | `lease-publication.test.mjs` |
| 20 | Result-cache reclaim requires `--apply --all-hosts-stopped` (exit 2 without it); on Windows the sweeper decides private ownership per platform instead of calling every root foreign-owned | `lib/cli/result-cache.js`, `lib/kernel/result-cache-gc.js` | `result-cache-gc-lock.test.mjs`, `cli-destructive-hints.test.mjs` |
| 21 | Re-reading the same file at the same revision gets an "unchanged" notice, but only after checking role/callId/content/args against the real request and five `lstat` fields | `lib/projections/native/read-dedup.js` | `native-read-evidence.test.mjs` |
| 22 | Explicitly provisioned shells are ordered numerically, so a newer build is no longer shadowed by an old one (`1.9.0` vs `1.10.0`) | `lib/shells/paths.js` | `shells-version-order.test.mjs` |
| 23 | Reclaim and cleanup hints always carry the stop assertion, so copying one cannot delete a directory that is still in use | `lib/cli/result-cache.js` | `cli-destructive-hints.test.mjs` |

### Verification and rollback

```console
npm run test:local                       # same suites, resolved by the script (no shell glob)
bash test/local/run-all.sh               # primary run: 74 test files, 76 suites, ends with "=== overall PASS"
node --test test/local/<name>.test.mjs   # one file only; a *.test.mjs glob does not expand on Windows
bash test/local/run-all.sh               # the harness the repo ships: ends with "=== overall PASS"
npm run preset:check                     # preset drift against the installed host (exit 0 when in sync)
node --check lib/ptc/lesson-latch.js     # run per edited file
```

Reading the latch log: `folded: true` followed by `kind: reteach` means the lesson was folded and
re-delivered once (a second fold logs `skip`); `fold` without `reteach` means the folded range does
not hold the lesson; no `fold` at all means the provider was never called (check `DSH_OPS_LATCH_LOG`).

Pre-change backups stay next to the originals as `.bak-<date>-<purpose>`
(`ptc.js.bak-20261124-taught-session-scope`, `README.en.md.bak-20261124-local-ops-state`, …); restoring one
is a plain copy back to the original name.

## Optional read-only OPS sidebar

Enable `tui.enabled` on the `dsh-ops-local` row in dsh-TUI and restart to add the OPS sidebar without stealing focus or executing tools. Without `tuiPanels`, only that optional row stays pending. See [Sidebar guide](docs/tui-panel.md). While focused, use `f` to filter, `n`/`p` for local pages and `a` to acknowledge all-session alerts; only bounded retained metadata is browsed, never fetched result pages.

## Documentation

- [Third-party preset integration API](docs/integration-api.md) · [External Native providers](docs/external-provider.md) · [Scoped diagnostics](docs/diagnostics.md)

- [Usage](docs/usage.md) · [Troubleshooting](docs/troubleshooting.md) · [Component reference](docs/component-reference.md) · [Configuration reference](docs/configuration-reference.md)
- [Windows runtime evidence](docs/windows-runtime-evidence.md): payload compatibility, Low integrity, MSYS startup and antivirus/approval diagnostics.
- [What a call costs](docs/performance.md): the host floor, the resident worker, why fewer calls beat faster calls, and what we deliberately left alone.
- [Native PTC](docs/native-ptc.md) · [Manual validation](docs/manual-validation.md)
- [Contributing](docs/CONTRIBUTING.md) · [Roadmap](docs/roadmap.md) · [Changelog](docs/CHANGELOG.md) · [Provenance](docs/PROVENANCE.md)
- [CI troubleshooting](docs/ci-troubleshooting.md) · [CI 排错说明](docs/ci-troubleshooting.zh.md)

## Generated files and gates (maintainers)

Two files are **generated**. Editing them is a contract change, so the diff is the review.

- `docs/tool-contracts.md`: built from the capability catalogue and the error table in `lib/kernel/errors.js`; the counts are not restated here, because a number written in prose goes stale. `npm run contracts:build` rewrites it, `npm run contracts:check` compares without writing and runs inside `verify:release`.
- `test/fixtures/golden/*.json`: normalised results of twelve native worker frames. Regenerate with `DSH_OPS_UPDATE_GOLDEN=1 node --test test/local/golden-surfaces.test.mjs`; normalisation removes only the fixture root, revisions, request ids and clocks, and everything else is compared byte for byte.

Run everything with `node scripts/test-local.mjs` (823 tests) or `node bin/check-release.mjs` (native payloads, type reconciliation and the contract document).

## Windows Bash diagnostics

Windows Bash diagnostics: `dsh-ops ladder` reports image and ancestor integrity
labels separately from static MSYS hash compatibility. A Low-labelled executable
can start a Low child even in full access, preventing writes to existing
Medium/unlabeled files. Unreadable labels remain unknown. See
[integrity inspection](docs/troubleshooting.md#windows-bash-integrity-labels).

## License

The current dsh-ops source is distributed under the **MIT License**; see [LICENSE](LICENSE). Versions before 0.3.2 bundled Apache-2.0-licensed FastCtx source; that source was removed together with the background component, and no FastCtx code or binary is part of the current distribution. FastCtx's license text and upstream notice are retained in `licenses/fastctx/`, and its historical attribution is preserved in [NOTICE](NOTICE).

The separate Windows Bash payload package (the npm optional dependency `@dsh-ops/bash-win32-x64`) is distributed under its upstream components' licenses: Git for Windows includes GPL-2.0 and other licensed components, whose original licenses, notices and provenance records are kept with the payload. PowerShell stays host-managed and is distributed under Microsoft's MIT and third-party component licenses. The plugin's MIT license does not replace those licenses. See [PROVENANCE.md](docs/PROVENANCE.md).

## Acknowledgements

Versions before 0.3.2 bundled and distributed [yc-duan](https://github.com/yc-duan)'s Codex plugin FastCtx and used its source code to provide the Rust tool surface. FastCtx's source was removed with the background component; the current `native/` Rust core is original MIT-licensed dsh-ops code. FastCtx's license text and the notice that must be reproduced remain in `licenses/fastctx/` and [NOTICE](NOTICE) as attribution for those earlier versions:

> This product includes FastCtx
> (https://github.com/yc-duan/fastctx), Copyright (c) 2026 yc-duan,
> used under the Apache License 2.0.
>
> FastCtx is redistributed and/or modified here by the maintainer of
> this distribution. Any such change is that maintainer's own work
> and their sole responsibility. It is not endorsed by, not
> supported by, and not attributable to the author of FastCtx, who
> accepts no liability of any kind arising from this distribution or
> from anything built on top of it.

## Maintainers

<table>
  <tbody>
    <tr>
      <td align="center" width="150"><a href="https://github.com/T-Auto"><img src="https://github.com/T-Auto.png?size=160" width="96" height="96" alt="T-Auto"></a><br><a href="https://github.com/T-Auto"><b>T-Auto</b></a></td>
      <td align="center" width="150"><a href="https://github.com/ccch1mneyyy"><img src="https://github.com/ccch1mneyyy.png?size=160" width="96" height="96" alt="ccch1mneyyy"></a><br><a href="https://github.com/ccch1mneyyy"><b>ccch1mneyyy</b></a></td>
      <td align="center" width="150"><a href="https://github.com/Haoming9527"><img src="https://github.com/Haoming9527.png?size=160" width="96" height="96" alt="Haoming9527"></a><br><a href="https://github.com/Haoming9527"><b>Haoming9527</b></a></td>
      <td align="center" width="150"><a href="https://github.com/Thatgfsj"><img src="https://github.com/Thatgfsj.png?size=160" width="96" height="96" alt="Thatgfsj"></a><br><a href="https://github.com/Thatgfsj"><b>Thatgfsj</b></a></td>
    </tr>
  </tbody>
</table>

*In no particular order*

---

## Contributors

[![Contributors](https://contrib.rocks/image?repo=T-Auto/dsh-ops)](https://github.com/T-Auto/dsh-ops)

## Star trend

[![Star trend chart](https://api.star-history.com/svg?repos=T-Auto/dsh-ops&type=Date)](https://star-history.com/#T-Auto/dsh-ops&Date)
