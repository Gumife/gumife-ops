# dsh-ops-local

> **Personal use only, and changed by an AI at my direction -- not engineered software.**
>
> The fork is mine: which parts to change, how, and what to keep are my decisions, with an AI doing the typing. The upstream code underneath is not mine, and I do not hold all of it in my head -- so "the fork runs" is not evidence that the layer below is sound. The loop is: something annoys me, I tell an AI to change it, I check that it now does what I wanted -- not that it is correct in every case.
>
> So: **do not run this in production, do not treat it as a reference implementation, and do not judge upstream by it.** Bug reports are welcome -- a bug somebody else found is the most useful thing this repository can get; there is no promise to fix it, and no pull requests. History may be force-pushed.

This is [`dsh-ops`](https://github.com/T-Auto/dsh-ops) after I bent it into the shape I use daily. The official repository is not here, and nothing is published to npm.

## What this is, and is not

- **Is**: one person's fork, installed into the local DSH profile with `link:` and run from source. Package `dsh-ops-local`, used on one machine.
- **Is**: code that an AI read through after the changes, with the reading and its conclusions kept in the repository (see below).
- **Is not**: a distribution. No package, no signature, no stable API, and no promise that it runs anywhere else -- it was verified on Windows x64 only.
- **Is not**: the upstream feature guide. Read [the upstream repository](https://github.com/T-Auto/dsh-ops) for that.

## What I changed

Every fork decision lives in one seam file, `lib/local/profile.js`, so an upstream merge meets one place instead of deletes scattered across the tree.

| Change | Where | What it does |
|---|---|---|
| `ops-ptc` preset and its components retired | `RETIRED_MODES`, `RETIRED_COMPONENTS`, `REGISTER_RETIRED_PRESETS = false` | Gone from the mode tables; the files stay so a merge keeps its shape |
| Three switches kept off the page | `UNEXPOSED_SWITCHES` | Still parsed and defaulted; deleting the keys would reject saved configs |
| `batchingGuidance` on by default except `minimal` | `POLICIES.batchingGuidance` | Upstream defaults it on for the ops-ptc preset alone |
| Executor ladder follows the real runtime | `EXECUTOR_OFFERED`, `EXECUTOR_FALLBACK`, with `lib/shells/resolve.js` | The bundled Niubash payload wins on Windows and a missing payload fails closed instead of dropping to MSYS; the page offers both rungs |
| Batch-teaching latch reads the session surface | the `ptc/batching-guidance` modules | A compression fold or a host restart no longer re-teaches a lesson the session already carries |

## The audit record (the only part worth your time)

The reason is concrete: the CSV recording which lines were read was rewritten whole twice, each time losing dozens of rows to a truncated read, while the checker still reported PASS. So "was it read" became something a script can check.

- [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md): seven fixed defects, **conclusions I retracted after checking them**, and observations left alone with the reason. The retractions matter more than the fixes -- they show this reading is fallible.
- [docs/AUDIT-COVERAGE.md](docs/AUDIT-COVERAGE.md) and [docs/coverage/](docs/coverage/): how far each file was read, with a snapshot that can be rolled back.
- [docs/MAINTENANCE.md](docs/MAINTENANCE.md): what to change, what to run, when it takes effect -- including the worker process that must be stopped before a payload swap.

## Running it

```bash
node scripts/test-local.mjs    # all 1299 tests, about 50 s
node bin/build-client.mjs     # rerun after lib/client/*.js (lib/client.js is a build product)
```

## Status (script output, not a quality claim)

- 1299 tests, 1296 passing, 0 failing, 3 skipped.
- 784 files and 121,471 lines read (JS 287, Rust 190, the rest 307); no `partial` rows, no `unread` rows.
- macOS FSEvents is implemented but **not wired into `MacFsSource`**, and Linux has unexercised paths; the report marks these "not verified" rather than treating them as conclusions.

## License

MIT, copyright `T-Auto and the dsh-ops contributors` ([LICENSE](LICENSE)). The `runtime/` payload ships GPL components, so [NOTICE](NOTICE) and `licenses/` are redistribution conditions and cannot be removed. Upstream is configured as the `upstream` remote with push disabled.
