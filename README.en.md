# dsh-ops-local

This is [`dsh-ops`](https://github.com/T-Auto/dsh-ops) after I bent it into the shape I use daily, together with the record of reading it. The official repository is not here, and nothing is published to npm.

## What this is, and is not

- **Is**: a personal fork, installed into the local DSH profile with `link:` and run from source. Package `dsh-ops-local`, version `0.6.0-local.3`.
- **Is**: 287 files under `lib/`, 190 `.rs` files under `native/`, 307 files across `test/`, `bin/` and `scripts/` -- **784 files read line by line**, with three ledgers and five gates behind that claim.
- **Is not**: a distribution. No package, no signature, no stable API, and no promise that it runs on your machine. It was verified on Windows x64 here and nowhere else.
- **Is not**: the upstream feature guide. Read [the upstream repository](https://github.com/T-Auto/dsh-ops) for that. This repository's own README, as it stood before the rewrite, is kept byte for byte in [docs/PREVIOUS-README.en.md](docs/PREVIOUS-README.en.md), including the caveats it wrote about its benchmark images.

## What I changed

Every fork decision lives in one seam file, `lib/local/profile.js`, so an upstream merge meets one place instead of deletes scattered across the tree.

| Change | Where | What it does |
|---|---|---|
| `ops-ptc` preset and its components retired | `RETIRED_MODES`, `RETIRED_COMPONENTS`, `REGISTER_RETIRED_PRESETS = false` | Gone from the mode tables; the files stay in the tree so a merge keeps its shape |
| Three switches kept off the page | `UNEXPOSED_SWITCHES` | `global.forceDefaultOpsPtc`, `tui.enabled` and one more stay parsed and defaulted; deleting the keys would reject saved configs |
| `batchingGuidance` on by default except `minimal` | `POLICIES.batchingGuidance` | Upstream defaults it on for the ops-ptc preset alone |
| Executor ladder follows the real runtime | `EXECUTOR_OFFERED`, `EXECUTOR_FALLBACK`, with `lib/shells/resolve.js` | On Windows the bundled Niubash payload wins and a missing payload fails closed instead of dropping to MSYS; the page now offers both that payload and an explicit Git Bash path |
| Batch-teaching latch reads the session surface | see the branch note in [docs/PREVIOUS-README.en.md](docs/PREVIOUS-README.en.md) | A compression fold or a host restart no longer re-teaches a lesson the session already carries |

## The audit record

The code is not unusual. What is unusual is that it was read line by line and the evidence stayed in the repository. The reason is concrete: the ledger -- the CSV that records which lines were read -- was rewritten whole twice, each time losing dozens of rows to a truncated read, while the checker still reported PASS.

- [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md): seven fixed defects, conclusions I retracted after checking them, and observations deliberately left alone with the reason.
- [docs/AUDIT-COVERAGE.md](docs/AUDIT-COVERAGE.md): all 784 files named, with three CSVs saying how far into each one the reading went.
- [docs/MAINTENANCE.md](docs/MAINTENANCE.md): where to change what, which gates to run, when a change takes effect -- including that a payload swap needs the worker process stopped first, which no amount of reading the code tells you.
- [docs/coverage/](docs/coverage/): ledger snapshots, so the denominator can be rolled back.

## Layout

| Path | Contents |
|---|---|
| `lib/` | Runtime JS. `lib/client.js` is a build product; edit `lib/client/*.js` and rebuild |
| `native/` | Rust: index, search, document parsing, IPC. Tests sit beside each module as `*_tests.rs` |
| `test/local/` | 274 suites; `node scripts/test-local.mjs` runs them all |
| `scripts/`, `bin/` | Build, release checks, gates |
| `docs/` | Design notes, the audit record, ledger snapshots |

## Running it

```bash
node scripts/test-local.mjs     # everything: 1299 tests, about 50 s
node bin/build-client.mjs       # after editing lib/client/*.js
node bin/check-client.mjs       # proves the bundle still matches its sources
```

The coverage ledgers and the delivery gate live in the workspace that runs the plugin, not here: `ops-coverage/check.mjs`, `check-js-ranges.mjs`, `check-rust.mjs`, `check-aux.mjs`, plus `verify.ps1` (11 delivery checks). They measure how much was read, so they evolve separately from the code.

## State and limits

- Tests: **1299 total, 1296 pass, 0 fail, 3 skipped**.
- Coverage: `lib` 287 files / 38,884 lines, `native` 190 files / 52,002 lines, the remaining 307 files / 30,585 lines -- **784 files, 121,471 lines**, with `partial` and `unread` both zero.
- Verified on Windows x64 only. The macOS FSEvents path exists but is **not wired into `MacFsSource`**, and Linux has unexercised paths; both are marked unverified in the ledger and the report rather than presented as working.
- No benchmarks are published. The two benchmark images in the upstream README have nothing to do with this repository, `bench/` is not shipped, and none of it can be recomputed here.

## Upstream and licence

MIT, copyright `T-Auto and the dsh-ops contributors` (see [LICENSE](LICENSE)). Upstream `T-Auto/dsh-ops` is configured as the `upstream` remote with push disabled, so changes here never flow back.
