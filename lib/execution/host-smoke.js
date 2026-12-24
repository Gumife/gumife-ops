/** Prove, inside the real host, that the pipe frame path works - once per mount.
 *
 * Three failures in one week were invisible from the outside: a spawn method called detached
 * (so the service threw and the client fell back to one-shot forever), a handle that carried no
 * pipes, and a payload that predates the frame protocol. Each one turned the fast path off while
 * every tool kept returning correct answers, so nothing in a result said "you are on the slow
 * path now".
 *
 * This drives the same API surface the fast path uses - spawn with pipe stdio, write a real
 * envelope, read a reply line, terminate - and writes one record per mount. It never throws and
 * never blocks a mount past the deadline: a failed smoke is a record, not a boot failure.
 *
 * @module dsh-ops/execution/host-smoke
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dshHome } from "../paths.js";
import { workerEnvelope } from "./protocol.js";
import { PACKAGE_ROOT, resolveWorker } from "./runtime.js";
import { serviceSpawner } from "./service-spawner.js";

export const SMOKE_SCHEMA = "dsh-ops/host-smoke@1";
/** A mount may not wait longer than this for the proof.
 *
 * Eight seconds looked generous against a warm worker (a stat frame is 5 ms) and was wrong:
 * the proof runs while the host is still booting, and the first real mount spent 6.4 s inside
 * that one frame - 7.0 s of an 8 s budget. A deadline that a cold start nearly hits reports a
 * failure the next boot would not have, and a warning that fires on every restart is noise an
 * operator learns to ignore. Twenty seconds leaves the contention room without letting a hung
 * frame pass as healthy.
 */
const DEFAULT_DEADLINE_MS = 30000;
/**
 * How long a terminated worker gets to settle before the proof sends a kill.
 *
 * Measured on 2026-12-16: the mount proof frame step took 12,061 ms while the host was still
 * booting, and the terminate step reported "did not settle within 2000 ms" having actually waited
 * 7,308 ms - a timer on a blocked event loop is not wall clock, so a two-second budget named a
 * number it had not spent. Twenty seconds had already been raised once for the same reason; five
 * seconds plus a real kill covers the boot case without letting a leak pass as healthy.
 */
const TERMINATE_MS = 5000;
/** How long the escalated kill gets, once the polite request did not settle. */
const ESCALATE_MS = 2000;
const REPLY_CAP = 256 * 1024;
const STDERR_CAP = 8 * 1024;

/** A test process must not write the operator real state directory. */
function inTestProcess(env, argv1) {
    if (typeof env.NODE_TEST_CONTEXT === "string" && env.NODE_TEST_CONTEXT !== "")
        return true;
    const entry = argv1 === undefined ? process.argv[1] : argv1;
    return typeof entry === "string" && /\.test\.(mjs|cjs|js|ts)$/.test(entry);
}

/** Where the record lives; undefined means "do not record", which is the off switch. */
export function smokeFile(env = process.env, argv1) {
    const explicit = env.DSH_OPS_SMOKE_FILE;
    if (explicit === "off")
        return undefined;
    if (typeof explicit === "string" && explicit !== "")
        return explicit;
    if (inTestProcess(env, argv1))
        return undefined;
    return join(dshHome(env), "dsh-ops", "host-smoke.json");
}

/** Write the record, or say nothing when recording is off. */
export function recordSmoke(record, file) {
    if (file === undefined)
        return false;
    try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
        return true;
    }
    catch {
        return false;
    }
}

/** Read the last record: { record }, or { error } naming why there is none. */
export function readSmoke(file) {
    if (file === undefined)
        return { error: "recording is off" };
    let text;
    try {
        text = readFileSync(file, "utf8");
    }
    catch (error) {
        return { error: error?.code === "ENOENT" ? "missing" : String(error?.message ?? error) };
    }
    let record;
    try {
        record = JSON.parse(text);
    }
    catch (error) {
        return { error: "the record is not JSON: " + String(error?.message ?? error) };
    }
    if (record?.schema !== SMOKE_SCHEMA)
        return { error: "the record has schema " + String(record?.schema) + ", not " + SMOKE_SCHEMA };
    return { record };
}

function step(name, startedAt, now, ok, extra = {}) {
    return { step: name, ok, ms: now() - startedAt, ...extra };
}

/** Settle a promise or a timer, whichever comes first; the timer never keeps the process alive. */
function waitFor(promise, ms) {
    return new Promise((resolve) => {
        let done = false;
        const finish = (value) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            resolve(value);
        };
        const timer = setTimeout(() => finish({ kind: "deadline" }), ms);
        timer.unref?.();
        Promise.resolve(promise).then((value) => finish({ kind: "settled", value }), (error) => finish({ kind: "rejected", error: String(error?.message ?? error) }));
    });
}

/**
 * Run the proof against a live subprocess service and return the record.
 *
 * @param {object} options - { spawn, binary, cwd, root, target, deadlineMs, now }.
 * @returns {Promise<object>} the record, whether or not every step passed.
 */
export async function runHostSmoke(options) {
    const { spawn, binary, cwd, root, target } = options;
    const deadlineMs = Number.isFinite(options.deadlineMs) ? options.deadlineMs : DEFAULT_DEADLINE_MS;
    const now = typeof options.now === "function" ? options.now : () => Date.now();
    const startedAt = now();
    const steps = [];
    const record = { schema: SMOKE_SCHEMA, at: new Date(startedAt).toISOString(), pid: process.pid, binary, target, ok: false, totalMs: 0, deadlineMs, steps };
    let handle;

    await prove();
    await shutdown();
    record.totalMs = now() - startedAt;
    record.ok = steps.length > 0 && steps.every((entry) => entry.ok === true);
    return record;

    async function prove() {
        // Step 1: the service accepts pipe stdio. A detached method throws here, which is
        // exactly the failure that used to be swallowed into "resident unsupported".
        const spawnAt = now();
        try {
            handle = spawn({ argv: [binary, "--serve"], cwd, stdio: { stdin: "pipe", stdout: "pipe", stderr: "pipe" }, graceMs: 1000 });
        }
        catch (error) {
            steps.push(step("spawn", spawnAt, now, false, { error: String(error?.name ?? "Error") + ": " + String(error?.message ?? error) }));
            return;
        }
        steps.push(step("spawn", spawnAt, now, true));

        // Step 2: the handle carries the three pipes and a done promise.
        const pipesAt = now();
        const missing = [];
        if (typeof handle?.stdin?.write !== "function")
            missing.push("stdin.write");
        if (typeof handle?.stdout?.on !== "function")
            missing.push("stdout.on");
        if (typeof handle?.stderr?.on !== "function")
            missing.push("stderr.on");
        if (typeof handle?.done?.then !== "function")
            missing.push("done");
        if (missing.length > 0) {
            steps.push(step("pipes", pipesAt, now, false, { error: "the handle has no " + missing.join(", ") }));
            return;
        }
        steps.push(step("pipes", pipesAt, now, true));

        // Step 3: a real envelope goes in and one reply line comes back.
        const frameAt = now();
        let buffer = "";
        let stderr = "";
        let settled = false;
        let settle;
        const reply = new Promise((resolve) => { settle = resolve; });
        handle.stdout.on("data", (chunk) => {
            buffer += String(chunk);
            if (buffer.length > REPLY_CAP)
                buffer = buffer.slice(-REPLY_CAP);
            const index = buffer.indexOf("\n");
            if (index < 0 || settled)
                return;
            const line = buffer.slice(0, index);
            buffer = buffer.slice(index + 1);
            if (line.trim() === "")
                return;
            settled = true;
            settle({ line });
        });
        handle.stderr.on("data", (chunk) => {
            if (stderr.length < STDERR_CAP)
                stderr += String(chunk).slice(0, STDERR_CAP - stderr.length);
        });
        let envelope;
        try {
            envelope = workerEnvelope("file", { root, scope: "host-smoke", tool: "stat", args: { path: target }, read_only: true, deny_roots: [], deny_credential_names: false }, 5000);
        }
        catch (error) {
            steps.push(step("frame", frameAt, now, false, { error: "the envelope could not be built: " + String(error?.message ?? error) }));
            return;
        }
        try {
            handle.stdin.write(JSON.stringify(envelope) + "\n");
        }
        catch (error) {
            steps.push(step("frame", frameAt, now, false, { error: "writing the envelope failed: " + String(error?.message ?? error) }));
            return;
        }
        const answer = await waitFor(reply, Math.max(1000, deadlineMs - (now() - startedAt)));
        if (answer.kind !== "settled") {
            steps.push(step("frame", frameAt, now, false, { error: "no reply line before the deadline" }));
            return;
        }
        let parsed;
        try {
            parsed = JSON.parse(answer.value.line);
        }
        catch {
            steps.push(step("frame", frameAt, now, false, { error: "the reply is not JSON: " + answer.value.line.slice(0, 120) }));
            return;
        }
        const status = typeof parsed?.status === "string" ? parsed.status : undefined;
        // A completed stat means the frame protocol, the safety fence and the payload agree.
        if (status === "completed" || status === "partial") {
            steps.push(step("frame", frameAt, now, true, { reply: status }));
            return;
        }
        const code = parsed?.error?.code;
        steps.push(step("frame", frameAt, now, false, { reply: status, error: "the worker answered " + String(status) + (code ? " (" + String(code) + ")" : "") + (stderr === "" ? "" : "; stderr: " + stderr.slice(0, 200)) }));
    }

    async function shutdown() {
        if (handle === undefined)
            return;
        const terminateAt = now();
        // A process that ignores terminate is a leak the operator pays for, so kill it before
        // recording the leak. A terminate that throws is the same leak, so one helper serves both.
        const killQuietly = () => {
            try {
                if (typeof handle.kill === "function") {
                    handle.kill();
                    return true;
                }
            }
            catch (killError) {
                // A kill that throws cannot be retried; the record below carries why it was needed.
                void killError;
            }
            return false;
        };
        try {
            handle.terminate?.();
        }
        catch (error) {
            // `escalated` means a kill was attempted, exactly as it does on the ignored path: a
            // record that only says ok:false cannot tell a doctor whether the leak was even tried.
            const killed = killQuietly();
            const after = killed ? await waitFor(handle.done, ESCALATE_MS) : { kind: "deadline" };
            steps.push(step("terminate", terminateAt, now, after.kind === "settled", {
                error: String(error?.message ?? error),
                ...(killed ? { escalated: true, afterError: true } : {}),
            }));
            return;
        }
        const settleOutcome = (budget) => waitFor(handle.done, budget);
        const settled = await settleOutcome(TERMINATE_MS);
        if (settled.kind === "settled") {
            steps.push(step("terminate", terminateAt, now, true));
            return;
        }
        // A process that ignores terminate is a leak the operator pays for, so kill it before
        // recording the leak: the courtesy is ours, the leaked process is theirs.
        const escalated = killQuietly();
        const killed = escalated ? await settleOutcome(ESCALATE_MS) : { kind: "deadline" };
        if (killed.kind === "settled") {
            steps.push(step("terminate", terminateAt, now, true, { escalated: true }));
            return;
        }
        const elapsedMs = now() - terminateAt;
        steps.push(step("terminate", terminateAt, now, false, {
            ...(escalated ? { escalated: true } : {}),
            error: "the process did not settle within " + String(elapsedMs) + " ms (budget " + String(TERMINATE_MS) + " ms)" + (escalated ? ", even after a kill" : ", and no kill was available"),
        }));
    }
}

/**
 * Run the proof once per mount and leave one record behind.
 *
 * A failed proof is a record, never a thrown error: a row that cannot prove its fast path must
 * still publish tools. The record is what turns "the fast path quietly stopped being used" into
 * something the doctor can name.
 *
 * @param {object} root - the plugin row (or anything with `inject`).
 * @param {object} [options] - { workerConfig, env, platform, deadlineMs, now, spawn }.
 */
export function mountHostSmoke(root, options = {}) {
    const env = options.env ?? process.env;
    const file = smokeFile(env);
    const platform = options.platform ?? process.platform;
    const at = () => new Date().toISOString();
    const base = () => ({ schema: SMOKE_SCHEMA, at: at(), pid: process.pid, ok: false, totalMs: 0, steps: [] });
    const write = (record) => recordSmoke(record, file);
    if (platform !== "win32") {
        // The frame payload ships for Windows only; the other targets still carry upstream
        // prebuilts that read one envelope from stdin and exit.
        write({ ...base(), skipped: "the --serve payload ships on win32 only" });
        return;
    }
    let launched = false;
    const launch = (scope) => {
        if (launched)
            return;
        launched = true;
        let binary;
        try {
            binary = resolveWorker(options.workerConfig ?? {});
        }
        catch (error) {
            write({ ...base(), error: "the worker payload could not be resolved: " + String(error?.message ?? error) });
            return;
        }
        const subprocess = scope.get("subprocess");
        void runHostSmoke({
            spawn: serviceSpawner(subprocess, options.spawn),
            binary,
            cwd: PACKAGE_ROOT,
            root: PACKAGE_ROOT,
            target: join(PACKAGE_ROOT, "package.json"),
            deadlineMs: options.deadlineMs,
            now: options.now,
        }).then(write, (error) => write({ ...base(), binary, error: "the proof itself failed: " + String(error?.message ?? error) }));
    };
    try {
        root.inject(["subprocess"], launch);
    }
    catch (error) {
        // A host without the seam still runs tools; the proof is skipped, and it says so.
        write({ ...base(), error: "the host has no subprocess injection: " + String(error?.message ?? error) });
    }
}
