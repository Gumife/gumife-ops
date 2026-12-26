# dsh-gumife-ops

[中文](README.md) | English

A personal fork of [`dsh-ops`](https://github.com/T-Auto/dsh-ops), installed into the local DSH profile with `link:` and run from source. Not published to npm. The changes were made by an AI at my request -- no promise that it works, do not run it in production. Bug reports are welcome; there is no promise to fix them and no pull requests.

## Baseline

- **Version**: `0.6.0-local.7` here; upstream `main` is `0.5.11`. The local number advances on its own, so it **does not** name any upstream tag.
- **Install**: `link:` into the profile, nothing else. The `npm i dsh-ops` command and the plugin market in upstream's docs install the upstream package, not this code.

## How it differs from upstream

Every **decision** sits in one file, `lib/local/profile.js`, so an upstream merge hits one seam; the decisions take effect elsewhere (the executor rungs are resolved in `lib/shells/resolve.js`).

| Change | Where | Effect |
|---|---|---|
| `ops-ptc` preset and its components retired | `RETIRED_MODES` / `RETIRED_COMPONENTS` / `REGISTER_RETIRED_PRESETS = false` | The registry no longer receives it; the files stay in the tree |
| Three switches parse but never appear on the page | `UNEXPOSED_SWITCHES` | Deleting the keys would reject a saved config, so they are only hidden |
| `batchingGuidance` on everywhere but `minimal` | `POLICIES.batchingGuidance` | Upstream enables it for ops-ptc alone |
| The executor rungs follow what the runtime resolves | `EXECUTOR_OFFERED` / `EXECUTOR_FALLBACK` | Windows runs the bundled Niubash payload by default, and the page now says so |
| Batch-teaching reads the session surface | see [PREVIOUS-README.md](PREVIOUS-README.md) | A compression fold or a host restart no longer re-teaches a lesson the session carries |

## What is actually different in use

- **The resident worker works**: the release package's `runtime/win32-x64` holds a worker **built on this host** that speaks the `--serve` frame protocol. Upstream's `0.5.7` prebuilt answers only at stdin EOF, so it cannot hold a frame stream and resident execution falls back to "one process per call" on every target. What that saves here is about 16 ms per call (15 runs on this host: median 16.3 ms, cold start 138 ms, `node bin/measure-worker-spawn.mjs`) -- not the hundreds of milliseconds this difference is easy to be sold as.
- **A lesson is not taught twice**: the latch reads the session surface, so a compression fold or a host restart does not re-teach it.
- **The page matches the runtime**: both executor rungs are listed, and picking one runs that one.

## Coverage record

The reason is concrete: the CSV recording which lines had been read was rewritten whole twice, each time losing dozens of rows to a truncated read, while the check still reported PASS. So "has this been read" became something a script can verify.

- [docs/AUDIT-REPORT.md](docs/AUDIT-REPORT.md): defects fixed, conclusions retracted after checking, observations left alone on purpose
- [docs/AUDIT-COVERAGE.md](docs/AUDIT-COVERAGE.md): all 786 files named one by one
- [docs/MAINTENANCE.md](docs/MAINTENANCE.md): what to change, what to run, when it takes effect

Numbers, as script output rather than a claim of quality: 287 JS files, 191 Rust files, 308 others -- 786 files and about 122k lines, with `partial` and `unread` both zero; the local suite runs 1302 tests with no failures.

## Running it

```bash
git clone --depth 1 https://github.com/Gumife/gumife-ops.git
cd ~/.dsh/profiles/<profile>   # after the two edits below
pnpm install
```

Use **pnpm**, not npm: npm does not understand the `link:` protocol and fails with `EUNSUPPORTEDPROTOCOL`. DSH ships pnpm under its runtime directory.

**Prefer the `.zip` on the Release page** (about 14 MB, worker included): unpack it anywhere and point `link:` at that directory -- no clone, no Rust toolchain.

**Cloning is for people changing the code.** The repository carries no `runtime/`: that is build output, and 166 MB of third-party binaries does not belong in version control. A fresh clone therefore has no worker and has to produce one before staging: `node bin/native-runtime.mjs stage --input <dir> --platform win32-x64`, where `<dir>/win32-x64/dsh-ops-worker.exe` is the file just built under `native/target/release`.

Check the install afterwards:

```bash
node bin/dsh-ops.mjs doctor     # should report ok lines and no failures
node bin/dsh-ops.mjs provision-shells --bash --dry-run   # report the payload; drop --dry-run to install
```

The payload lives in two places: `provisioned` (`<DSH_HOME>/dsh-ops/shells/niubash`, which resolution prefers) and `bundled` (`runtime/win32-x64/niubash` inside the package). **From 0.6.0-local.3 the package no longer carries it**: it is 100 MB, and packing it expands Niubash's 174 hardlinked command names into copies that turn a 30 MB package into 431 MB. So on Windows run `node bin/dsh-ops.mjs provision-shells --bash` once after installing; it downloads the pinned version with the platform's own `curl`, checks sha256, stages it and unpacks it into the provisioned path. It will not download again. The file tools do not need this step.

Then change **two places** in the profile's `package.json`, with the path you cloned to:

```json
"dependencies": { "dsh-gumife-ops": "link:C:/Users/you/code/gumife-ops" }

"dsh": { "profile": { "bundles": [ "...", "dsh-gumife-ops" ] } }
```

The first installs the package, the **second one enables it**: a dependency without a `bundles` entry loads nothing and reports nothing. It has to be an **absolute** path written with forward slashes (the backslash form is untested). Restart DSH, then run `node bin/dsh-ops.mjs doctor`, which should print `9 ok, 0 warn`.

`runtime/win32-x64` alone is 152MB, so the shallow clone matters. `runtime/win32-x64` alone is 152MB, so the shallow clone matters.

- **Requirements**: DSH `>=0.2.2-rc.1 <0.4.0-0`, Node `^22.19 || >=24`. Outside those ranges the host refuses to load it.
- **Platforms**: win32-x64, linux-x64, darwin-arm64 and darwin-x64 all ship a prebuilt worker in the package; the **bash payload is Windows only and no longer shipped**, so run `provision-shells --bash` once on Windows, and other platforms use the system bash and report that rung missing when there is none -- the file tools are unaffected.
- **Not verified**: it has actually run on Windows x64 only, on one machine. The workers for other platforms are in the tree but untested, and installing on a second machine is untested too; treat those combinations as present but unproven, not as a promise.

## License

MIT, see [LICENSE](LICENSE). `NOTICE` and `licenses/` matter: `runtime/` ships third-party binaries, `gawk` and `niugit` among them are GPL, and removing a licence or its source pointer stops satisfying the redistribution terms.
