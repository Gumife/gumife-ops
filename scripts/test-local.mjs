/**
 * One working verification entry for this checkout.
 *
 * The inherited `npm test` / `npm run verify` chain points at scripts/build.mjs and
 * test/run.mjs, neither of which exists here; the suites that do live here are the
 * local regressions under test/local. This runs every one of them in a single node
 * --test process, so the exit code reflects the whole set.
 *
 * A failing run keeps its full output under native/target (git-ignored): a summary line
 * scrolls away, and one full-suite failure has already happened with no record of which
 * test it was. The path is printed so the next reader can open it instead of re-running.
 */
import { mkdirSync, mkdtempSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { availableParallelism } from "node:os";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describeProbe, probeBash } from "./shell-probe.mjs";
import { listSuites, stillPresent } from "./suite-files.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const dir = join(root, "test", "local");
/** Keep the last few failures; native/target is disposable, but not unbounded. */
const KEEP_FAILURES = 5;
let files = listSuites(dir);
if (files.length === 0) {
    console.error("no test/local/*.test.mjs found");
    process.exit(2);
}

const shell = probeBash();
if (!shell.ok) {
    console.error(describeProbe(shell));
    process.exit(2);
}

console.log("running " + files.length + " suites from test/local");
const started = Date.now();
/**
 * How many suite files run at once.
 *
 * Two hundred and sixty files take about fifteen minutes serially and under a minute in
 * parallel: the cost is almost entirely starting a node process per file (about three seconds
 * each), not the tests themselves. A shared `DSH_HOME` stays safe under concurrency — measured
 * with zero failures — so isolation does not have to change to get the speed.
 *
 * Capped at four rather than the core count on purpose. This runs while someone may be playing
 * a game or editing: a verification step that makes the machine unusable gets skipped, which
 * costs more than the remaining seconds it saves. Measured here — serial ~900 s, four-way ~60 s,
 * eight-way 35 s — most of the gain arrives by four.
 */
// A temp directory this sandbox refuses to write turns every mkdtemp into EPERM, which then
// reads as a plugin defect. Probe once; fall back to a directory this checkout owns.
{
    const os = await import('node:os');
    const nodePath = await import('node:path');
    const nodeUrl = await import('node:url');
    const nodeFs = await import('node:fs');
    let writable = true;
    try {
        const probe = nodeFs.mkdtempSync(nodePath.join(os.tmpdir(), 'dsh-ops-temp-probe-'));
        nodeFs.rmSync(probe, { recursive: true, force: true });
    }
    catch { writable = false; }
    if (!writable) {
        const fallback = nodeUrl.fileURLToPath(new URL('../native/target/tmp/', import.meta.url));
        nodeFs.mkdirSync(fallback, { recursive: true });
        process.env.TEMP = fallback;
        process.env.TMP = fallback;
        console.error('test-local: system temp is not writable; using ' + fallback);
    }
}
const DEFAULT_CONCURRENCY = Math.min(4, Math.max(2, availableParallelism() - 1));
const concurrency = process.env.DSH_OPS_TEST_CONCURRENCY;
const limit = ["--test-concurrency=" + (concurrency !== undefined && /^[1-9][0-9]*$/.test(concurrency) ? concurrency : DEFAULT_CONCURRENCY)];
/**
 * A run must not write the operator state it is only supposed to measure.
 *
 * The usage ledger, the resident health snapshot, the capability cache and the spawn trace all
 * resolve under `DSH_HOME`, and the trace is also armed by a marker file in that home. A suite that
 * inherited the real home left its own records there: measured 2026-12-16, the spawn trace gained
 * entries with `argv: "fake-c"` from `resident-client.test.mjs` because the host marker was armed.
 * Every run gets a private home and a marker path that does not exist.
 */
const testHome = mkdtempSync(join(tmpdir(), "dsh-ops-test-home-"));
const childEnv = {
    ...process.env,
    DSH_HOME: testHome,
    DSH_OPS_SPAWN_TRACE_MARKER: join(testHome, "no-trace.on"),
};
const runSuites = (list) => spawnSync(process.execPath, ["--test", ...limit, ...list], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: childEnv,
});
let result = runSuites(files);
/* A suite that vanished between the listing and the spawn is not a failing test: node reports the
 * missing module and the whole run reads as a regression (this cost a delivery gate once — the
 * named file had been removed by its owner while the gate was running). Re-list once and re-run what
 * is left; only a second failure is a verdict about this tree. */
const vanished = files.length - stillPresent(files).length;
if (result.status !== 0 && vanished > 0) {
    const relisted = listSuites(dir);
    if (relisted.length > 0) {
        console.error("the suite list changed during the run (" + String(vanished) + " file(s) gone); re-listing and retrying once");
        files = relisted;
        result = runSuites(files);
    }
}
const stdout = typeof result.stdout === "string" ? result.stdout : "";
const stderr = typeof result.stderr === "string" ? result.stderr : "";
if (stdout !== "")
    process.stdout.write(stdout);
if (stderr !== "")
    process.stderr.write(stderr);
if (result.error !== undefined) {
    console.error("the test process could not start: " + String(result.error?.message ?? result.error));
    process.exit(1);
}
if (result.status === 0)
    process.exit(0);

// Keep the whole run, not the tail: the failing test name lives in the reporter block that a
// summary line never shows.
const target = join(root, "native", "target");
const stamp = new Date(started).toISOString().replace(/[:.]/g, "-");
const latest = join(target, "test-failure.log");
const dated = join(target, "test-failure-" + stamp + ".log");
const body = [
    "dsh-ops-local suite failure",
    "  started   " + new Date(started).toISOString(),
    "  duration  " + String(Date.now() - started) + " ms",
    "  exit      " + String(result.status),
    "  suites    " + String(files.length),
    "",
    "--- stdout ---",
    stdout,
    "--- stderr ---",
    stderr,
    "",
].join("\n");
try {
    mkdirSync(target, { recursive: true });
    writeFileSync(latest, body);
    writeFileSync(dated, body);
    const dated_logs = readdirSync(target).filter((name) => name.startsWith("test-failure-")).sort();
    for (const name of dated_logs.slice(0, Math.max(0, dated_logs.length - KEEP_FAILURES))) {
        try {
            unlinkSync(join(target, name));
        }
        catch {
            // a log already gone is not worth failing over
        }
    }
    console.error("");
    console.error("the failing run is saved to " + latest);
    console.error("a dated copy is at " + dated);
}
catch (error) {
    console.error("the failing run could not be saved: " + String(error?.message ?? error));
}
process.exit(result.status ?? 1);
