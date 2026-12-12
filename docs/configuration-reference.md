# Configuration reference

English | [中文](配置参考.md)

OPS ships **one `dsh-ops` row**, following the single-row plugin-page model. Built-in and explicitly
configured custom presets share one consumer assembler. Installation does not opt unknown presets in.
Plugin authors can also mount the [public integration API](integration-api.md) independently.

## Single-row switches

| Section | Defaults and behavior |
| --- | --- |
| `global` | `bash`, `hidePwsh`, `hideOfficialTools`, `dynamicTools` all true; each gates the corresponding row-managed consumer choice |
| `minimal` | Enabled; no resident file surface; optional Bash and dynamic selection |
| `standard`, `cordis` | Enabled; resident Native inspect/glob/grep profile, optional Bash, replacement and discovery |
| `ptc` | Enabled; typed resident APIs and progressive SDK loading under actual host PTC presentation, plus batch-call context guidance (`batchingGuidance`, default true for `ptc` in the packaged section; explicit false disables it) |
| `presets` | Empty by default; map of exact preset ids to explicit consumer options |
| `discovery` | Enabled; default built-in Native pool, maxResults 3, no always-loaded selections |
| `panel`, `tui` | Disabled by default; opt-in capture and read-only sidebar |
| `resultCache` | Enabled; sweeps idle result-cache roots at start-up and after the last owner unloads. `maxRoots`/`maxTotalBytes` default 0 (report only), `maxAgeMs` defaults to 3600000 (idle grace), `sweepEnabled` defaults true |
| `other.pwsh7Link` | When absent follows companion detection; saved boolean wins |
| `disk` | Read-only ownership report; `status.includeRepository` false and `status.maxEntries` 5000 by default; the `retention` block is a validated contract only (no eviction in this release) |
## Resident worker (`residentWorker`)

`auto` (default) probes the worker binary once with `--capabilities`. A binary that answers
`{"serve":true,"protocol":1}` is kept alive and reused across calls: one process per binary, keyed
by path, mtime and size.

The verdict is also written to `<DSH_HOME>/dsh-ops/capabilities.json`, keyed by the binary's
SHA-256, because it is a property of the binary rather than of one host process. A restart then
costs one hash (a few milliseconds) instead of the probe spawn, and a replaced binary gets a new
key and is probed again. `DSH_OPS_CAPABILITY_CACHE=off` disables the record; a cache that cannot be
read or written is treated as empty and never fails a call. `off` restores one process per call, for operators who would rather not
hold a process open.

Each entry records the two channels independently, and "never asked" stays distinguishable from
"asked and answered no": an entry without `bash` means the shell channel was never probed, so it is
probed on next use instead of being read as a permanent no. Retention keeps the eight most recently
written entries in insertion order, so two answers written inside the same millisecond cannot evict
the one that was just written.

The probe runs with stdin closed, so a pre-frame binary — which reads stdin to EOF before it
answers — replies instead of hanging the capability check. When the capability is absent, when
`residentWorker` is `off`, when five consecutive frames fail, or when a job command carries a
confinement wrapper (which is rebuilt per call, so it cannot be reused), the call takes the
one-shot path. Those fallbacks change speed, never the answer.

A resident process is reclaimed after thirty minutes idle and terminated when the plugin row unloads.
A frame that outlives its budget is answered in band with a `TIMEOUT` error and the process is
retired, so the next call starts a fresh one instead of writing into a dying pipe.


`disk.status.*` and the reserved `disk.retention.*` keys are YAML-only. See [Disk and cache](disk-and-cache.md) for
the resource inventory, the read-only `dsh-ops disk status` report and what it deliberately never scans.

The page uses native Switch controls. Built-in cards start collapsed. Disabling a card greys its
switches without erasing saved values. Standard/PTC/OPS PTC/Cordis have `residentTools` (default true),
independent of dynamic loading. Minimal retains its intentionally non-resident default; an explicit
consumer for `minimal` can select a different profile. Bash has an independent publication switch.
File replacement and Windows host-PowerShell hiding are independent.

Bundle switches apply an AND gate and preserve each consumer's saved intent. Companion linkage
forces every row-managed `hidePwsh` off, keeping the host shell available to `dsh-win-pwsh7`.
An unsaved linkage means untouched: saving another switch never turns detection into a stored
value, while flipping the link itself is always written (on or off). Detection reads the profile
that installed this package, so it also answers in the host process, where no `DSH_PROFILE_DIR` is
set.
These are publication choices, not filesystem permissions. No switch bypasses host authorization.

Saves use exact nested paths and the revision read by the page. Unchanged fields are not written;
conflicts retain the draft. Reset reloads current saved values. The runtime status section shows
actual host platform, managed/Git Bash, PowerShell and companion facts. Installation/removal needs
a preview and explicit execution; configuration saves do not deploy binaries or alter PATH.

## Persistent shell (`persistentShell`)

`false` (default). When `true`, one parent Bash is kept alive between `ops_bash` calls instead of
starting `bash -c` per call. Every command still runs in its own `( ... )` subshell, with stdin
pointed at the null device, an explicit `cd`, an explicit environment and its own output files, so
cwd, exported variables, aliases and functions cannot survive a call: the parent never executes
user code. What it removes is the interpreter start, measured on Git Bash at about 130 ms of a
145 ms call; the same machine measured 26-32 ms per call with this option on.

The key is accepted on a mode section and on a custom preset row's options, beside `bashPath`: a
row that names its own shell executable also decides whether that shell is kept alive. A mode row
needs it on the row itself — the mode resolver used to refuse the key, which meant the whole row was
rejected rather than the shell starting per call.

A timeout, a cancellation, or a command that kills the parent retires that parent and the next call
starts a new one. With the pool busy (two parents by default), or a parent that cannot live in this
host at all, the call hands over to the resident worker and only then to the one-shot spawn. The
reason is recorded in `~/.dsh/dsh-ops/resident-health.json` and shown by
`dsh-ops resident`, not carried on the tool result: the host validates that result against a closed
schema, and one extra key makes it reject the whole call. `script_path` calls always take the
one-shot path.

Two more facts an operator needs, both learned the hard way: a parent that dies before its first
frame is remembered for ten minutes, so a broken chain costs one failed start instead of one per
call; and every mount probes the parent once, writing its verdict - alive, or its exit code and
last words - to `~/.dsh/dsh-ops/parent-shell-smoke.json`. Read that file first when `ops_bash`
feels slower than documented: it says whether the fast path ran at all.

It is off by default on purpose: a shell that stays alive between calls is a behaviour the operator
opts into, not something a mount turns on for them.

## Batch-call guidance (`batchingGuidance`)

`standard`, `ptc` and `cordis` accept one extra YAML-only key, `batchingGuidance` (default true in the
packaged section). It changes no tool surface: it only adds context around `run_code` programs. Off
contributes no extra context; explicit `batchingGuidance: false` disables it. On, the guidance is delivered
in two places, from an external English Markdown file:

- **Once at session start**: one plugin-context message joins the session's first accepted non-empty
  user-message batch (step-tail, source `dsh-ops:step-tail` / `batching-guidance`). It enters logged history,
  so the model's first request already sees the whole procedure: the first-line `// plan:` comment, the
  dependency split, the load-before-call step and four copyable trajectories.
- **On a thin program**: when a **root** `run_code` program breaks one of three latched categories, a short
  notice is appended to that call's own result as `additionalContexts`. The tool result keeps its value, its
  content and its existing contexts; the program is never blocked or rewritten.
- The three categories are `bypass` (file work through the shell or `node:fs`), `plan` (no `// plan:` on the
  first physical line) and `shape` (a single operation in its own round trip). Each speaks at most once per
  agent session: compliance does not re-arm it and a new turn does not reset it, so a model that fixes a
  category and then regresses hears the same notice only once. A notice is spent only once the host
  accepted it: if delivery fails, the category stays armed and the next violating program retries it.
- Delivery priority is `bypass`, then `plan`, then `shape`: one program earns at most one notice.
- Only the root call is inspected (`exec.parent === undefined`). Nested `tools.ops_*` calls belong to the PTC
  execution and say nothing about the shape of the step.
- The analysis is a literal heuristic over the program text: a loop or `map` counts one dispatch site, not its
  runtime fan-out, and strings or comments can mislead it. Notices say so, nothing claims a measured dispatch
  count, and a cancelled or never-dispatched call is not analysed.
- The step tiers and the reminder semantics are not part of the taught message: they live in a resident system
  prompt section (`lib/ptc/standing-guidance.js`, priority 3300), re-rendered on every request and never written
  to history, so a compaction cannot drop them.
- Every latch decision is appended to `<DSH_HOME>/dsh-ops/latch/latch.jsonl`; `DSH_OPS_LATCH_LOG` takes an
  absolute path, and `0` turns the log off.
- Everything is plugin-context history and the tool schema is untouched, so the system prompt and its cache
  survive. The lesson counts as spent only once it appears as a durable `user/message`; a batch withdrawn
  before admission (cancellation, rejection) leaves the next accepted batch free to teach it again.

`batchingTelemetry` (same row, YAML-only, default `false`) emits one structured log line per delivered
notice, for example `dsh-ops batching: turn=3 category=plan plan=1 bypass=0 shape=2 total=3`. It is
observation only: no context, no message, no extra dependency.

The text file is `prompts/batching-guidance.md` (shipped with the package, English, editable). It is read
once per path and cached in the process, so restart to apply edits; an unreadable file logs one warning and
skips delivery, an empty file also skips, and a failed delivery only logs a warning without rewriting the
tool result.

**Contrast-arm usage.** To compare the guidance against a no-guidance baseline, set
`batchingGuidance: false` on the section you want silent (for example `ptc`) and leave it true on the
comparison section. Both keys are YAML-only: the plugin page has no switch, and a saved `dsh-ops` row
override replaces the packaged config as a whole, so add them explicitly after upgrading.

### Disclosure tier

`disclosurePolicy` on a `ptc` or `ops-ptc` row picks what the model sees before it has loaded
anything. `on-demand` (the default, and the legacy path) keeps only the resident set in the first
round and publishes `ops_load_sdk` so the rest can be loaded; `full` publishes every selectable API
in the first round and withdraws the loader, because there is nothing left to load. A row without a
PTC surface refuses the key instead of carrying it silently, and a bundle switch that turns dynamic
loading off hands a `full` row back to `on-demand`. An upgrade, a save, or a mode switch never selects
`full` on its own.
### Editable tool catalog

`toolIndexFile` on an `ops-ptc` row (and only there) names a JSON catalog relative to the DSH home.
Entries are `{id, name, description, executor}` with `version: 1`; ids match
`^[a-z][a-z0-9._-]{0,63}$`, the file must be a regular file under 256 KiB with at most 256 entries,
and `executor` must be a built-in OPS tool. The packaged `catalogs/ops-tools.json` is always read; a
user catalog appends entries and may not reuse a packaged id. A user catalog that cannot be read,
parsed or trusted is reported once and ignored — the packaged directory keeps working — because the
whole point of the fallback is that a typo costs extra entries, not the row.

**Retired here.** This checkout retires the `ops-ptc` preset (`RETIRED_MODES` in `lib/local/profile.js`),
so no live row reaches this catalog: the section above describes upstream behaviour that does not run in
this fork. The files stay so an upstream merge keeps its shape.

Entries carry a trust tag: only `ops` entries may be rendered into a system prompt, because anything
able to write the DSH home can influence a user catalog and a prompt must never carry that text.
### Loaded schema budget

`maxLoadedChars` on a PTC row caps the schema characters a session may load on demand, in the same
unit `ops_load_sdk` reports as `costChars`. `0` or an absent key means no budget. The resident set is
not charged: it is published whether or not the loader runs, so the ceiling measures growth. A
refused load names the additions, the characters already loaded and the ceiling, and asks for
`unload: true` first; nothing is queued. A successful load also reports `loadedChars` and
`maxLoadedChars` beside `costChars`.

## Explicit custom consumers

```yaml
presets:
  acme-chat:
    enabled: true
    files: true
    residentTools: true
    residentNames: [read_files, stat]
    shell: false
    hidePwsh: false
    discovery: true
    allowedTools: [diff, grep]
    alwaysLoaded: [diff]
    replaceOfficial: false
    promptPolicy: true
    extraGuidance: Use bounded repository inspection.
    externalTools: [acme_lookup]
    externalAlwaysLoaded: []
    externalDisabled: []
```

A row saved by an older page may carry a preset body under `options:` instead of the flat keys. Both
shapes are accepted, one preset at a time: a key written beside `options` (the page's newest edit)
wins over the value inside it, and a malformed `options` is still refused by name.

The settings page reads the same shape, because its bundle is generated from these sources: a preset
saved under `options` shows its real switches instead of defaults, and toggling one switch keeps the
nested keys it did not touch.

The map key is the exact preset id; do not repeat `preset` inside it. Custom records appear on the
same native-switch page, with enabled/files/resident/Shell/hiding/discovery/guidance switches. The
host descriptor also accepts the detailed validated options; name lists and executor paths can be
saved in YAML. Dot-containing ids are single path segments, not interpreted as nested objects.
Unlisted presets remain unchanged. An explicit binding for a built-in id overrides its default
consumer in either mount order. `enabled: false` keeps that explicit override disabled instead of
falling back to the built-in surface; scoped diagnostics remain accessible.

| Option | Default / meaning |
| --- | --- |
| `profile` | `native`; shortcuts are `native`, `ptc`, `discovery`, `shell` |
| `files` | true for native/PTC, false for discovery/shell; controls resident built-in file surface |
| `residentTools` | true; false removes baseline residency, not explicit discovery selections |
| `residentNames` | Native raw names: `inspect_local_file`, `glob`, `grep`; exact list may be empty. `read_files`/`result` use discovery by default |
| `shell` | false except shell profile; authorized resident Bash, never a discovery choice |
| `hidePwsh` | defaults to `replaceOfficial && shell`; independent Windows shell hiding |
| `presentation` | native except PTC profile; selects projection, never changes host presentation |
| `discovery` | true except shell profile; false removes the selector/SDK loader, not explicit startup selections |
| `allowedTools` | all supported loadable tools when discovery is enabled, otherwise empty |
| `alwaysLoaded` | empty; must be allowed; separate from the Native residentNames profile |
| `replaceOfficial` | false; replaces only ready, admitted file counterparts; conditional official tools may remain visible |
| `promptPolicy` | true; guidance names only actually published tools |
| `extraGuidance` | empty; Native-only guidance, rejected in PTC |
| `externalTools` / `externalAlwaysLoaded` / `externalDisabled` | empty; explicit external allow/startup/deny lists, disabled wins |
| `binaryPath` / `bashPath` | managed worker/Shell resolution unless explicitly selected |
| `required` | false; missing required worker fails activation |
| `denyCredentialReads` | true; Native-only override, PTC rejects overrides and retains its boundary |
| `downloadGuard.template` | empty; inert until set. A suggested command with standalone unquoted `{url}` (required) and optional `{file}` arguments; never executed automatically |
| `downloadGuard.shell` | `bash` by default; `pwsh` quotes suggested arguments for PowerShell. See [download guard](download-guard.md) for the opt-in row section and detection limits |
| `delivery-gate.enabled` | false; runs a workspace acceptance script when a turn stops and steers back with the tail of a failure. See [delivery gate](delivery-gate.md) |
| `delivery-gate.scripts` | first existing name wins; Windows defaults `verify.ps1`→`verify.sh`, elsewhere the reverse |
| `delivery-gate.maxRounds` / `timeoutMs` / `minGapMs` / `tailChars` | 2 / 900000 / 15000 / 1200; re-steer budget per session (the run keeps happening past it), single-run timeout, minimum gap between two automatic runs, tail characters kept |
| `delivery-gate.shell` | empty; bash that runs a non-`.ps1` script. Empty means Git Bash is looked up on Windows and `/bin/bash` is used elsewhere; no usable bash disables the row instead of failing every turn |
| `allowSystemShellFallback` | false; retained for compatibility and read by nothing: Windows never falls back to an ambient Bash and a POSIX host's own Bash is already the rung; use explicit `bashPath` |

In 0.5, enabling official-tool replacement does not guarantee that a conditional official tool disappears from the model's tool table. When the OPS counterpart has conditional admission, OPS keeps the official registration visible and guards its dispatch only when the same captured step toolSet admits the counterpart and the consumer still has current authority. An absent, revoked or not-yet-ready counterpart cannot disable the official tool as well. Safe unconditional resident replacements may still use host restrictions. OPS never wraps official definitions or hides tools from inside admission conditions or prompt assembly.

`shell: false` retains explicit `bashPath`, `allowSystemShellFallback` and `hidePwsh` intent,
but does not publish Bash or hide the host shell. Re-enabling Shell applies those saved choices.
The custom PTC card locks `files` on and explains that `residentTools` controls startup APIs.
PTC requires `files: true`, actual run_code-only host
presentation and the host PTC runtime. PTC does not accept `residentNames` or external Native
providers as typed SDKs. [Third-party PTC provider registration is not supported](external-provider.md).

Standalone `integration({ preset, ...options })` uses the same options and assembler but belongs
to its own mounting plugin; unrelated bundle global switches do not control it. Avoid duplicate
bindings for the same id/scope. See [scope/lifetime restrictions](integration-api.md#lifecycle-and-ownership).

## Built-in advanced configuration

Built-in sections retain validated worker/Shell settings (`binaryPath`, `required`, `bashPath`,
`denyCredentialReads`, `promptPolicy`, `extraGuidance`, `allowSystemShellFallback`) and the
`publishBashTool` alias for `bash`. `ptc.allowedTools` / `ptc.alwaysLoaded` control typed SDK APIs;
`discovery.allowedTools` / `discovery.alwaysLoaded` configure the built-in Native pool. Use
`presets.<id>` for an exact fully customized profile rather than adding preset-name exceptions.
`resultCache` is a YAML section: the default sweep only reclaims roots with no snapshot data left
(empty roots, or scope directories holding just the lock). The aggregate root/byte budgets default
to 0 and mark over-budget roots as blocked in the report; the sweep never deletes a root that still
holds snapshot data. `dsh-ops result-cache status|reclaim [--apply]` reports and runs the same
bounded pass.

Host subprocess spill retention is bounded by three more built-in keys. `spillRetentionDays`
(default 30; `0` reports only and never deletes) is the window applied to the mtime of a spilled
file. `spillTotalBudgetMiB` (default 256; `0` disables the budget) caps the total retained bytes,
evicting the oldest first. `spillSweepEnabled` (default true) controls the automatic pass on
component activation and every 256 settlements. Only paths recorded at a settlement in
`<DSH_HOME>/ops-spill-ledger.jsonl` are eligible, at most 64 files are removed per pass, and the
host's `dsh-subprocess-*` directories are never removed. Inspect and sweep from the CLI with
`dsh-ops bash-runtime spill-report` (see [usage](usage.md)).

The bundle's `discovery.enabled` controls built-in **Native** dynamic entry publication, not the
PTC SDK loader. PTC loading follows `ptc.dynamicTools` and `global.dynamicTools`. The Native keys
are `maxResults` (1–5, default 3), `allowedTools`, `alwaysLoaded`, `binaryPath`, `required` and
`denyCredentialReads`; alwaysLoaded must be allowed. Per-preset dynamic switches and the global
switch must also be enabled for the selector. Native and PTC selectors do not execute actions;
activation takes effect on the next model step.

A mode row or the bundle can widen the worker budget with `toolCallTimeoutMs` (1–600000 ms, default 30000).
It bounds one worker call — the execution envelope and the per-call deadline — not a display timer. It is
accepted on a core section, a mode row, `discovery` and `ptc`; a bundle-wide `global.toolCallTimeoutMs`
wins over a mode row's own value. The settings page does not surface it, so it is YAML-only.

## Credential and execution boundaries

The credential fence protects every direction: a denied path cannot be used as a read source or
as a write, copy/move destination or removal target. The historical name `denyCredentialReads`
therefore covers more than reads. It defaults on even in danger-full-access. Refusals
report `CREDENTIAL_DENIED`, no effect and no retry, and do not disclose denied paths or parents.
`DSH_OPS_DENY_READ` can widen the fence; disabling the Native override is an explicit operator
choice for that consumer, not an authorization grant.

Windows Niubash bytes are hashed against the frozen manifest only by the package build and
`provision-shells --bash`. Selection checks that the pinned files are present with their pinned
sizes and reads no contents. The first Bash call in a process prepares one copied runtime at
`<DSH_HOME>/dsh-ops/shells/niubash-prepared/<manifest hash>`, including command faces and six
startup directories. Source files are never hardlinked into it. Later calls reuse that runtime without
per-call cloning, hashing, seals or execution receipts, while every call follows the current host policy (`confine` in restricted modes).
`DSH_HOME` must place the prepared runtime outside the session workspace; each call enforces this.
`DSH_OPS_EXEC_ROOT` and `NIUBASH_VERIFY=deep` are deprecated and ignored by runtime execution.
Only offline legacy execution-tree reclamation still reads `DSH_OPS_EXEC_ROOT` to discover old roots.
A prepared version missing a pinned file or with a wrong size is moved aside and rebuilt once from
the selected payload; failed repair reports both causes instead of looping. After the first successful preparation in a process, other prepared
versions and broken/retired leftovers, plus staging leftovers of the selected hash only are renamed to `.retired-<uuid>`
siblings before best-effort deletion. Only exact prepared-version names and real directories are
touched; a refused rename is not retried until the next host start. `cache status/reclaim --kind
exec-tree` also lists/reclaims these non-current prepared directories (including other hashes'
staging leftovers), never the current hash. If another profile with a different Niubash pin retires
the selected version, its next call prepares that pin once from its selected verified source,
without retiring other versions.

Custom MSYS Bash in Windows restricted modes requires the pinned build and verified private IPC proxies. Unsupported
custom Bash returns `EXECUTOR_UNAVAILABLE`; never bypass confinement or change shells as a repair.
POSIX Bash uses the host executable and host sandbox. Worker and Shell explicit selections never
silently substitute a different executable. PowerShell installation is a separate host action;
OPS does not bundle or override the host PowerShell executable.

## Capture and sidebar

`panel.enabled` starts/stops capture. `capture` defaults true inside an enabled panel; explicit
legacy false remains off. `textLimit` is 64–100000 (default 2000), `maxSessionBytes` is
65536–268435456 (default 8388608). Capture writes only to the session workspace's `.dsh-ops/panel/`,
never the real DSH home. Reports can contain conversation/tool text; ignore that directory in Git.
Stopping cancels queued I/O and waits for issued work, retaining recoverable NDJSON rather than
starting a final fold. `tui` accepts `maxSessions`, `maxActive`, `recentLimit` only; it grants no tool
execution. See [sidebar limits](tui-panel.md#limits).

## Migration

The bundle no longer inserts separate `mode-*`, `discovery`, `compat`, `panel`, `tui`, `shell`,
`file`, `ptc`, `hide-official` or `background` rows. Delete saved overrides after migrating their
values to the single row; OPS never rewrites the profile automatically. Retained legacy component
modules warn and stay inert under the merged bundle. `dsh-ops/compat` was removed with the old
compatibility switch; use `hideOfficialTools: false` / `replaceOfficial: false` and `hidePwsh: false`.

Old FastCtx keys remain type-checked for saved configuration migration only; they do not enable an
old executor. `configUpdateVersion` is a migration marker, not a capability switch. `shellPolicy`,
`deniedHostTools`, `replaceTools` and related old hiding keys do not belong to current consumers:
the single row has no `shell` section, so a saved `shellPolicy` or `deniedHostTools` there is rejected
as an unknown section and the whole row publishes no ops tool. Retire those keys and use each
preset's `hidePwsh` instead. The one exception is a retired preset's own section (`ops-ptc`): it
is validated and then dropped instead of rejecting the row, so a restored upstream config keeps its tools, and
config update 3 removes the section from the saved row.

Because the marker lives in the row body, it has no place in the single-row shape:
`resolveMergedConfig` rejects `configUpdateVersion` as a section, inside `global` and inside a
preset, so updates 1–2 only ever ran for pre-merge component rows and never will for a merged
profile. That is the decision, not an oversight — nothing in the merged shape needs those two steps
(a stale switch fails loud as an unknown key instead of being quietly rewritten), and the one cleanup
it does need, dropping a retired preset section, is update 3 through `mountRetiredSectionCleanup`.
A future update written for merged rows needs the marker's home added in the same change as the key
that is read (`global`, or a `metadata` section); `lib/config-updates.js` records why, and
`test/local/merged-marker-home.test.mjs` keeps the "nowhere" claim executable.

## Regenerating the browser bundle

`lib/client.js` is generated from `lib/client/*.js`, `lib/settings/runtime-contract.js`,
`lib/adapter/dsh/browser.js` and `lib/local/profile.js` by `npm run build:client`
(`bin/build-client.mjs`, using the TypeScript compiler on `PATH`). The bake wraps every module in
the `window.__ModuleLoader__` map the host expects and refuses to write text that does not parse.

- Edit any of those sources: run `npm run build:client`, because the committed bundle is what ships.
- `npm run build:client -- --check` reports up to date or stale without writing (exit 0 or 1).
- `npm run check:client` compares the bundle's module map and exports against the sources.
  `bin/client-baseline.json` is empty by design; it stays so a deliberate difference has to be
  named instead of quietly ignored.

## See also

- [Integration API](integration-api.md), [external providers](external-provider.md), [diagnostics](diagnostics.md)
- [Internal architecture](internal-architecture.md), [usage](usage.md), [troubleshooting](troubleshooting.md)
- [Dynamic tool directory](dynamic-tool-directory.md)
