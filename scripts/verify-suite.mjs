/**
 * Run the repository gates for the acceptance script, but only when the tree changed.
 *
 * The delivery gate runs `verify.ps1` at the end of every turn, so a 12-second suite cannot be
 * unconditional. It can still be real: the key below covers every source file this repository
 * ships or tests (path, size, mtime), so a changed tree runs the suite and an unchanged one is a
 * 0.2-second stat walk that says out loud it skipped.
 *
 * The stamp lives in native/target (git-ignored) and is only written after both gates pass, so a
 * failed run keeps the previous key and the next attempt runs again.
 *
 * Usage: node scripts/verify-suite.mjs [--force] [--quiet]
 * Exit: 0 gates passed or nothing changed, 1 a gate failed, 2 the key could not be computed.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Everything a gate result depends on: shipped code, scripts, and tests. */
const TREES = ["bin", "lib", "scripts", "test", "native"];
/** Build output and dependencies are not inputs; native/target holds the stamp itself. */
const SKIP = new Set(["node_modules", "target", ".git"]);
const STAMP = join(ROOT, "native", "target", "verify-suite.stamp.json");
const FAILURE_LOG = join(ROOT, "native", "target", "test-failure.log");
/**
 * Suites whose assertions start real workers and time them: under a dozen parallel suites they can
 * fail on a busy machine. Only these earn the sequential re-run; anything else fails immediately.
 */
const LOAD_SENSITIVE = new Set(["resident-burst.test.mjs", "resident-busy-real.test.mjs"]);

function walk(dir, out) {
    let names;
    try {
        names = readdirSync(dir, { withFileTypes: true });
    }
    catch {
        return;
    }
    for (const entry of names) {
        if (SKIP.has(entry.name))
            continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            walk(full, out);
            continue;
        }
        if (!entry.isFile())
            continue;
        let stat;
        try {
            stat = statSync(full);
        }
        catch {
            continue;
        }
        // Keep the sub-millisecond part: an edit that preserves the byte length is only visible in the
            // timestamp, and flooring it makes two writes in one tick look like an untouched file.
            out.push(relative(ROOT, full).split("\\").join("/") + " " + String(stat.size) + " " + String(stat.mtimeMs));
    }
}

/** The key of the current tree: any edit, rename, add or delete changes it. */
export function treeKey(root = ROOT) {
    const rows = [];
    for (const tree of TREES) {
        const dir = join(root, tree);
        if (existsSync(dir))
            walk(dir, rows);
    }
    rows.sort();
    const hash = createHash("sha256");
    hash.update(rows.join("\n"));
    return { key: hash.digest("hex"), files: rows.length };
}


const DEFAULT_GATES = [
    { name: "suite", argv: (root) => [join(root, "scripts", "test-local.mjs")] },
    { name: "release", argv: (root) => [join(root, "bin", "check-release.mjs")] },
    {
        name: "rust-tests",
        // `cargo test` alone would need a linker and the MSVC environment; `check --all-targets`
        // type-checks every test target without linking, which is exactly the failure mode that sat
        // undetected for five days (a test file stopped compiling and no gate covered native/).
        run: (root) => {
            const cargo = process.platform === "win32" ? "cargo.exe" : "cargo";
            const probe = spawnSync(cargo, ["--version"], { stdio: "ignore" });
            if (probe.error || probe.status !== 0) {
                console.log("SKIP: cargo is not on PATH, the Rust test targets were not type-checked");
                return 0;
            }
            const result = spawnSync(cargo, ["check", "--workspace", "--all-targets", "--offline"], {
                cwd: join(root, "native"),
                stdio: ["ignore", "pipe", "pipe"],
                encoding: "utf8",
                maxBuffer: 64 * 1024 * 1024,
            });
            if (result.status !== 0) {
                const text = String(result.stdout ?? "") + String(result.stderr ?? "");
                console.error("verify-suite: the rust-tests gate failed (exit " + String(result.status) + ")");
                console.error(text.split("\n").slice(-20).join("\n"));
            }
            if (result.status === 0)
                console.log("rust-tests: every test target type-checks (cargo check --all-targets)");
            return result.status ?? 1;
        },
    },
];

/**
 * The environment the gates need.
 *
 * `packaging-surface` runs `npm pack`, and npm writes under `npm_config_cache`; with the host
 * default the sandbox refuses that path (EPERM) and the suite fails on a machine whose temp and
 * cache happen to be unwritable. The gate supplies both from native/target instead of inheriting
 * whatever the caller had, so a clean checkout and a confined shell give the same answer.
 */
function gateEnv(root) {
    const sandbox = join(root, "native", "target", "gate-env");
    mkdirSync(sandbox, { recursive: true });
    return {
        ...process.env,
        TEMP: sandbox,
        TMP: sandbox,
        npm_config_cache: join(sandbox, "npm-cache"),
        PATH: pathWithRealBash(),
    };
}

/**
 * Put a real MSYS bash first on PATH.
 *
 * The worker spawns `bash` by name, so the suite depends on the caller's PATH. Run from PowerShell
 * that name is the WSL launcher in WindowsApps, and four bash-driven tests return empty output —
 * which is how the acceptance gate failed the first time it ran the suite. A machine with Git Bash
 * installed gets its own bin directories, so the gate measures the tests instead of the caller.
 */
/** The bin directory a bash candidate names: a directory, or a path ending in bash.exe itself. */
export function bashCandidateDir(entry) {
    if (typeof entry !== "string" || entry === "")
        return undefined;
    if (existsSync(join(entry, "bash.exe")))
        return entry;
    return /[/\\]bash\.exe$/iu.test(entry) && existsSync(entry) ? dirname(entry) : undefined;
}
function pathWithRealBash(env = process.env) {
    const current = typeof env.PATH === "string" ? env.PATH : "";
    const parts = current.split(";").filter((entry) => entry !== "");
    const candidates = [env.DSH_OPS_TEST_BASH, "C:\\Program Files\\Git\\usr\\bin", "C:\\Program Files\\Git\\bin"]
        .map(bashCandidateDir)
        .filter((entry) => entry !== undefined && !parts.includes(entry));
    if (candidates.length === 0)
        return current;
    return [...candidates, ...parts].join(";");
}

/** Both gates, in order, with their output on the terminal. */
function runGates(quiet, root = ROOT, gates = DEFAULT_GATES) {
    return runGatesWith({}, quiet, root, gates);
}

/** The same, with per-run environment overrides (the sequential retry uses it). */
function runGatesWith(extraEnv, quiet, root = ROOT, gates = DEFAULT_GATES) {
    for (const gate of gates) {
        // A gate may bring its own run function; tests use that instead of spawning the real suite.
        let status;
        let captured = "";
        if (typeof gate.run === "function") {
            status = gate.run(root);
        }
        else {
            // Keep the whole result: with --quiet the failure tail is the only thing an operator sees,
            // and reaching for a variable that no longer exists turned that into a stack trace.
            const result = spawnSync(process.execPath, gate.argv(root), {
                cwd: root,
                stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit",
                encoding: "utf8",
                maxBuffer: 256 * 1024 * 1024,
                env: { ...gateEnv(root), ...extraEnv },
            });
            status = result.status ?? 1;
            captured = typeof result.stdout === "string" ? result.stdout + (typeof result.stderr === "string" ? result.stderr : "") : "";
        }
        if (status === 0)
            continue;
        console.error("verify-suite: the " + gate.name + " gate failed (exit " + String(status) + ")");
        if (quiet && captured !== "")
            console.error(captured.split("\n").slice(-20).join("\n"));
        return gate.name;
    }
    return undefined;
}

export function main(argv = process.argv.slice(2), options = {}) {
    const force = argv.includes("--force");
    const quiet = argv.includes("--quiet");
    const stampFile = options.stampFile ?? STAMP;
    let computed;
    try {
        computed = treeKey(options.root ?? ROOT);
    }
    catch (error) {
        console.error("verify-suite: the tree key could not be computed: " + String(error?.message ?? error));
        return 2;
    }
    const previous = readStampFrom(stampFile);
    if (!force && previous?.key === computed.key) {
        console.log("suite: unchanged since the last green run (" + computed.key.slice(0, 8) + ", " + String(computed.files) + " files)");
        return 0;
    }
    console.log("suite: " + (previous === undefined ? "no stamp yet" : "the tree changed") + ", running " + String((options.gates ?? DEFAULT_GATES).length) + " gates");
    const root = options.root ?? ROOT;
    const gates = options.gates ?? DEFAULT_GATES;
    let failed = runGates(quiet, root, gates);
    if (failed !== undefined && gates === DEFAULT_GATES && loadSensitiveOnly()) {
        // A suite that fails while a dozen others run beside it is measuring the load, not the code:
        // the timing assertions here start real workers. Re-run one suite at a time to tell the two
        // apart, and say so instead of quietly passing or failing on a coin flip.
        console.error("verify-suite: the suite gate failed under parallel load; re-running the load-sensitive suites alone");
        const retried = retryLoadSensitive(quiet, root);
        if (retried === 0) {
            failed = undefined;
            console.error("verify-suite: WARNING the parallel run disagreed with the serial one; these suites time real workers and are load-sensitive");
        }
    }
    if (failed !== undefined)
        return 1;
    try {
        mkdirSync(dirname(stampFile), { recursive: true });
        writeFileSync(stampFile, JSON.stringify({ key: computed.key, files: computed.files, at: new Date().toISOString() }, null, 2) + "\n");
    }
    catch (error) {
        console.error("verify-suite: the stamp could not be written: " + String(error?.message ?? error));
        return 0;
    }
    console.log("suite: all " + String(gates.length) + " gates passed; the stamp records " + computed.key.slice(0, 8));
    return 0;
}

/** Re-run just the suites that time workers, one at a time; they are the only ones the retry covers. */
function retryLoadSensitive(quiet, root) {
    const files = [...LOAD_SENSITIVE].map((name) => join(root, "test", "local", name)).filter((file) => existsSync(file));
    if (files.length === 0)
        return 1;
    return spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...files], {
        cwd: root,
        stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit",
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        env: gateEnv(root),
    }).status ?? 1;
}

/** Did only the load-sensitive suites fail? A missing log means "cannot tell", which is a no. */
function loadSensitiveOnly() {
    let text;
    try {
        text = readFileSync(FAILURE_LOG, "utf8");
    }
    catch {
        return false;
    }
    const files = new Set();
    for (const match of text.matchAll(/test at \S*?([A-Za-z0-9._-]+\.test\.mjs)/g))
        files.add(match[1]);
    if (files.size === 0)
        return false;
    for (const name of files)
        if (!LOAD_SENSITIVE.has(name))
            return false;
    return true;
}

function readStampFrom(file) {
    try {
        const value = JSON.parse(readFileSync(file, "utf8"));
        return typeof value?.key === "string" ? value : undefined;
    }
    catch {
        return undefined;
    }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url)))
    process.exit(main());
