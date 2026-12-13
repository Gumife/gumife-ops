/**
 * Prove, inside the real host, that a parent shell can start and answer a frame.
 *
 * The number that made this worth writing twice: one `bash -c` call costs about 135 ms on the
 * resident-worker path and 26-32 ms when a parent shell is already running. Inside the host the
 * parent refused to live at all - it exited before the first frame - while the very same code
 * answered normally from a plain node process. Nothing in a tool result could say why, and a
 * feature that cannot explain itself cannot be turned on.
 *
 * So this runs the same spec the feature uses (argv, cwd, pipe stdio), records whether the parent
 * is still alive, and if it is not, the exit code, the signal and the first bytes it said on the
 * way out. It never throws and never blocks a mount past its deadline.
 *
 * @module dsh-ops/execution/parent-smoke
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import os from "node:os";
import { dshHome } from "../paths.js";
import { PACKAGE_ROOT } from "./runtime.js";
import { serviceSpawner } from "./service-spawner.js";

const PARENT_SMOKE_SCHEMA = "dsh-ops/parent-smoke@1";
const MARKER = /\u0001(\d+)\u0002/;
const HEAD_CAP = 2048;
const DEFAULT_ALIVE_MS = 750;
const DEFAULT_FRAME_MS = 4000;

/** A test process must not write the operators real state directory. */
function inTestProcess(env, argv1) {
    if (typeof env.NODE_TEST_CONTEXT === "string" && env.NODE_TEST_CONTEXT !== "")
        return true;
    return typeof argv1 === "string" && /\.test\.(mjs|cjs|js|ts)$/.test(argv1);
}

export function parentSmokeFile(env = process.env, argv1 = process.argv[1]) {
    if (env.DSH_OPS_PARENT_SMOKE === "off")
        return undefined;
    if (typeof env.DSH_OPS_PARENT_SMOKE === "string" && env.DSH_OPS_PARENT_SMOKE !== "")
        return env.DSH_OPS_PARENT_SMOKE;
    if (inTestProcess(env, argv1))
        return undefined;
    return join(dshHome(env), "dsh-ops", "parent-shell-smoke.json");
}

export function recordParentSmoke(record, file) {
    if (file === undefined)
        return;
    try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
    }
    catch (error) {
        void error;
    }
}

export function readParentSmoke(file) {
    if (file === undefined)
        return undefined;
    try {
        return JSON.parse(readFileSync(file, "utf8"));
    }
    catch {
        return undefined;
    }
}

const head = (text) => (text.length <= HEAD_CAP ? text : text.slice(0, HEAD_CAP) + "\u2026");
const sleep = (ms) => new Promise((resolve) => { const timer = setTimeout(resolve, ms); timer.unref?.(); });

/**
 * Start one parent shell, say whether it lived, and end it either way.
 * @param {object} options - spawn adapter, binary, cwd, deadlines.
 * @returns {Promise<object>} one record per call.
 */
export async function probeParentShell(options) {
    const now = options.now ?? Date.now;
    const aliveMs = Number.isFinite(options.aliveMs) ? options.aliveMs : DEFAULT_ALIVE_MS;
    const frameMs = Number.isFinite(options.frameMs) ? options.frameMs : DEFAULT_FRAME_MS;
    const record = { schema: PARENT_SMOKE_SCHEMA, at: new Date(now()).toISOString(), pid: process.pid,
        binary: options.binary, ok: false, alive: false, steps: [] };
    const step = (name, extra) => { record.steps.push({ name, at: new Date(now()).toISOString(), ...(extra ?? {}) }); };
    let handle;
    let stdoutText = "";
    let stderrText = "";
    let buffer = "";
    const started = now();
    try {
        // The same spec the feature uses: pipe stdio, a deadline, and the binary. A probe that
        // checked a different spec would prove nothing about the path it claims to prove.
        handle = options.spawn({
            argv: [options.binary, "--noprofile", "--norc"],
            cwd: options.cwd,
            env: process.env,
            stdio: { stdin: "pipe", stdout: "pipe", stderr: "pipe" },
            graceMs: 1000,
        });
        record.spawnMs = now() - started;
        step("spawn", { ms: record.spawnMs });
    }
    catch (error) {
        record.error = "the parent could not be started: " + String(error?.message ?? error);
        step("spawn", { error: record.error });
        return record;
    }
    const pipes = {
        stdin: typeof handle?.stdin?.write === "function",
        stdout: typeof handle?.stdout?.on === "function",
        stderr: typeof handle?.stderr?.on === "function",
    };
    record.pipes = pipes;
    step("pipes", pipes);
    if (!pipes.stdin || !pipes.stdout) {
        record.error = "the host handle exposes no pipe stdio, so a parent shell cannot be driven";
        return record;
    }
    handle.stdout.on("data", (chunk) => {
        const text = String(chunk);
        stdoutText = head(stdoutText + text);
        buffer += text;
    });
    handle.stderr?.on?.("data", (chunk) => { stderrText = head(stderrText + String(chunk)); });
    let exited;
    const settle = { done: false, value: undefined };
    Promise.resolve(handle.done).then((value) => { settle.done = true; settle.value = value; }, () => { settle.done = true; });
    await Promise.race([Promise.resolve(handle.done).catch(() => undefined), sleep(aliveMs)]);
    record.aliveAfterMs = now() - started;
    if (settle.done) {
        exited = settle.value;
        record.exitCode = exited?.exitCode ?? null;
        record.signal = exited?.signal ?? null;
        record.stdoutHead = stdoutText;
        record.stderrHead = stderrText;
        step("exited-before-frame", { exitCode: record.exitCode, signal: record.signal, ms: record.aliveAfterMs });
        return record;
    }
    record.alive = true;
    step("alive", { ms: record.aliveAfterMs });
    let work;
    try {
        work = mkdtempSync(join(options.cwd ?? PACKAGE_ROOT, "ps-smoke-"));
    }
    catch {
        work = mkdtempSync(join(os.tmpdir(), "ps-smoke-"));
    }
    const posix = (value) => String(value).split("\\").join("/");
    const quote = (value) => "'" + String(value).split("'").join("'\\''") + "'";
    const script = "(" + "printf 'parent-frame\\n'" + ") </dev/null >" + quote(posix(join(work, "out")))
        + " 2>" + quote(posix(join(work, "err"))) + "; printf \"\\001%d\\002\" $?\n";
    const frameStart = now();
    try {
        handle.stdin.write(script);
        step("frame-written", { ms: now() - frameStart });
    }
    catch (error) {
        record.error = "the frame could not be written: " + String(error?.message ?? error);
        step("frame-written", { error: record.error });
        return finish(handle, record, work, now, step);
    }
    while (MARKER.exec(buffer) === null && now() - frameStart < frameMs)
        await sleep(25);
    const match = MARKER.exec(buffer);
    record.frameOk = match !== null;
    record.frameMs = now() - frameStart;
    step("frame", { ok: record.frameOk, ms: record.frameMs });
    record.ok = record.alive === true && record.frameOk === true;
    return finish(handle, record, work, now, step);
}

function finish(handle, record, work, now, step) {
    const startedAt = now();
    try {
        handle.stdin.end?.();
        handle.kill?.();
    }
    catch (error) {
        void error;
    }
    record.terminateMs = now() - startedAt;
    step("terminate", { ms: record.terminateMs });
    try {
        rmSync(work, { recursive: true, force: true });
    }
    catch (error) {
        void error;
    }
    return record;
}

/**
 * Mount-time wrapper: one probe per mount, one record, never a boot failure.
 * @param {object} root - the plugin row (or anything with `inject`).
 * @param {object} [options] - { enabled, binaryPath, env, platform, spawn, aliveMs, frameMs }.
 */
export function mountParentSmoke(root, options = {}) {
    const env = options.env ?? process.env;
    const file = parentSmokeFile(env);
    const platform = options.platform ?? process.platform;
    const base = () => ({ schema: PARENT_SMOKE_SCHEMA, at: new Date().toISOString(), pid: process.pid, ok: false, steps: [] });
    const write = (record) => recordParentSmoke(record, file);
    if (options.enabled !== true) {
        write({ ...base(), skipped: "persistentShell is off, so there is no parent shell to prove" });
        return;
    }
    if (platform !== "win32") {
        write({ ...base(), skipped: "the parent shell path is Windows-only for now" });
        return;
    }
    let launched = false;
    const launch = (scope) => {
        if (launched)
            return;
        launched = true;
        const subprocess = scope.get("subprocess");
        void probeParentShell({
            spawn: serviceSpawner(subprocess, options.spawn),
            binary: options.binaryPath,
            cwd: PACKAGE_ROOT,
            aliveMs: options.aliveMs,
            frameMs: options.frameMs,
        }).then(write, (error) => write({ ...base(), error: String(error?.message ?? error) }));
    };
    try {
        if (typeof root?.inject === "function")
            root.inject(["subprocess"], launch);
        else
            launch(root);
    }
    catch (error) {
        write({ ...base(), error: "the probe could not be mounted: " + String(error?.message ?? error) });
    }
}
