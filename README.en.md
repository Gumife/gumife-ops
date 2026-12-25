# dsh-ops-local

[中文](README.md) | English

A personal fork of [`dsh-ops`](https://github.com/T-Auto/dsh-ops), installed into the local DSH profile with `link:` and run from source. Not published to npm. The changes were made by an AI at my request -- no promise that it works, do not run it in production. Bug reports are welcome; there is no promise to fix them and no pull requests.

## Baseline

- **Version**: `0.6.0-local.3` here; upstream `main` is `0.5.11`. The local number advances on its own, so it **does not** name any upstream tag.
- **Install**: `link:` into the profile, nothing else. The `npm i dsh-ops` command and the plugin market in upstream's docs install the upstream package, not this code.

## How it differs from upstream

Every **decision** sits in one file, `lib/local/profile.js`, so an upstream merge hits one seam; the decisions take effect elsewhere (the executor rungs are resolved in `lib/shells/resolve.js`).

| Change | Where | Effect |
|---|---|---|
| `ops-ptc` preset and its components retired | `RETIRED_MODES` / `RETIRED_COMPONENTS` / `REGISTER_RETIRED_PRESETS = false` | The registry no longer receives it; the files stay in the tree |
| Three switches parse but never appear on the page | `UNEXPOSED_SWITCHES` | Deleting the keys would reject a saved config, so they are only hidden |
| `batchingGuidance` on everywhere but `minimal` | `POLICIES.batchingGuidance` | Upstream enables it for ops-ptc alone |
| The executor rungs follow what the runtime resolves | `EXECUTOR_OFFERED` / `EXECUTOR_FALLBACK` | Windows runs the bundled Niubash payload by default, and the page now says so |
| Batch-teaching reads the session surface | see [docs/PREVIOUS-README.md](docs/PREVIOUS-README.md) | A compression fold or a host restart no longer re-teaches a lesson the session carries |

## What is actually different in use

- **The resident worker works**: `runtime/win32-x64` holds a worker **built on this host** that speaks the `--serve` frame protocol. Upstream's `0.5.7` prebuilt answers only at stdin EOF, so it cannot hold a frame stream and resident execution falls back to "one process per call" on every target.
- **Scanning and search are faster**: every change and its before/after numbers are recorded in [runtime/win32-x64/provenance.json](runtime/win32-x64/provenance.json) -- for instance `grep lib/` at 158-161 ms -> 102-103 ms, a whole-checkout grep at 987-1001 ms -> 888-890 ms -- each noting that probe answers stayed byte-identical. **Those are numbers written down during rebuilds, not re-measured in this conversation.**
- **A lesson is not taught twice**: the latch reads the session surface, so a compression fold or a host restart does not re-teach it.
- **The page matches the runtime**: both executor rungs are listed, and picking one runs that one.

## Coverage record

The reason is concrete: the CSV recording which lines had been read was rewritten whole twice, each time losing dozens of rows to a truncated read, while the check still reported PASS. So "has this been read" became something a script can verify.

- [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md): defects fixed, conclusions retracted after checking, observations left alone on purpose
- [docs/AUDIT-COVERAGE.md](docs/AUDIT-COVERAGE.md): all 784 files named one by one
- [docs/MAINTENANCE.md](docs/MAINTENANCE.md): what to change, what to run, when it takes effect

Numbers, as script output rather than a claim of quality: 287 JS files, 190 Rust files, 307 others -- 784 files and about 121k lines, with `partial` and `unread` both zero; the local suite runs 1299 tests with no failures.

## Running it

```bash
git clone --depth 1 https://github.com/Gumife/gumife-ops.git
ln -s "$(pwd)/gumife-ops" ~/.dsh/profiles/<profile>/node_modules/dsh-ops-local
```

Then change **two places** in the profile's `package.json`, with the path you cloned to:

```json
"dependencies": { "dsh-ops-local": "link:C:/Users/you/code/gumife-ops" }

"dsh": { "profile": { "bundles": [ "...", "dsh-ops-local" ] } }
```

The first installs the package, the **second one enables it**: a dependency without a `bundles` entry loads nothing and reports nothing. It has to be an **absolute** path written with forward slashes (the backslash form is untested). Restart DSH, then run `node bin/dsh-ops.mjs doctor`, which should print `9 ok, 0 warn`.

`runtime/win32-x64` alone is 152MB, so the shallow clone matters. `runtime/win32-x64` alone is 152MB, so the shallow clone matters.

- **Requirements**: DSH `>=0.2.2-rc.1 <0.4.0-0`, Node `^22.19 || >=24`. Outside those ranges the host refuses to load it.
- **Platforms**: win32-x64, linux-x64, darwin-arm64 and darwin-x64 all ship a prebuilt worker; the **bash payload is Windows only**, so other platforms use the system bash and report that rung missing when there is none -- the file tools are unaffected.
- **Not verified**: it has actually run on Windows x64 only, on one machine. The workers for other platforms are in the tree but untested, and installing on a second machine is untested too; treat those combinations as present but unproven, not as a promise.

## License

MIT, see [LICENSE](LICENSE). `NOTICE` and `licenses/` matter: `runtime/` ships third-party binaries, `gawk` and `niugit` among them are GPL, and removing a licence or its source pointer stops satisfying the redistribution terms.
