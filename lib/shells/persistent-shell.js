/**
 * A parent Bash kept alive between calls, with every command still running in its own
 * clean subshell.
 *
 * Why a subshell: upstream documents the contract as "a fresh non-login shell without
 * persistent shell state" (docs/shell-coexistence.md), and the host states the reason -
 * determinism, no state leaking between calls. Running user code directly in the parent
 * would break that contract; running it in `( ... )` keeps it: the parent never executes
 * user code, so cwd, exports, aliases and functions cannot survive a call. What it buys
 * is the interpreter start (about 130 ms on Git Bash), measured at 28-32 ms per call
 * including the output files.
 *
 * Failure is contained: a timeout, a cancellation or a dead parent retires that parent
 * and the next call starts a new one; with the pool busy the caller is told so and falls
 * back to spawning the interpreter per call exactly as before.
 *
 * @module dsh-ops/shells/persistent-shell
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import { sanitizeStreamText, withTail } from './output-tail.js';

const MARKER = /\u0001(\d+)\u0002/;
const DEFAULT_MAX_OUTPUT_BYTES = 128 * 1024;
const DEFAULT_IDLE_MS = 30 * 60 * 1000;

/** POSIX single-quote: everything inside is literal, a quote is closed, escaped, reopened. */
function shellQuote(value) {
    return "'" + String(value).split("'").join("'\\''") + "'";
}

/** The exports that make the subshell see exactly the environment it was asked for. */
function envScript(wanted, applied) {
    const parts = [];
    for (const [key, value] of Object.entries(wanted)) parts.push("export " + key + "=" + shellQuote(value));
    for (const key of Object.keys(applied)) if (!(key in wanted)) parts.push("unset " + key);
    return parts.length === 0 ? "" : parts.join("; ") + "; ";
}

function readCapped(file, cap) {
    if (!existsSync(file)) return { text: "", truncated: false, bytesTotal: 0 };
    const bytes = statSync(file).size;
    const text = readFileSync(file, "utf8");
    if (bytes <= cap) return { text: sanitizeStreamText(text), truncated: false, bytesTotal: bytes };
    // The useful part of a failed command is its end, and this path kept only the head.
    return { text: sanitizeStreamText(withTail(text, cap)), truncated: true, bytesTotal: bytes };
}

const emptyStream = () => ({ text: "", truncated: false, bytesTotal: 0 });

/** Bash on Windows reads forward slashes; a backslash inside quotes is a literal character. */
const posixPath = (value) => String(value).split("\\").join("/");

/**
 * @param {object} input
 * @param {string} input.binary - absolute bash path
 * @param {(spec: object) => object} input.spawn - adapter, see nodeSpawn
 * @param {string} [input.tempRoot]
 * @param {number} [input.maxInstances]
 * @param {number} [input.idleMs]
 * @param {number} [input.maxOutputBytes]
 */
/**
 * A bounded machine code for why a parent went away, for the ledger's reason map.
 *
 * The map counts reasons, so it must not grow one key per pid or per message: an exit code
 * and a signal name are a small fixed vocabulary, and anything unreadable degrades to a
 * word that says so instead of inventing a cause.
 * @param {{ via?: string, code?: unknown, signal?: unknown, failure?: unknown }} [why]
 * @returns {string} one of `exit-<n>`, `signal-<NAME>`, `stdout-end`, `write-<code>`, `no-status`
 */
export function deathCode(why) {
    const via = why?.via;
    if (via === "exit") {
        if (why.failure !== undefined) return "exit-failure-" + String(why.failure).slice(0, 24);
        if (typeof why.signal === "string" && why.signal !== "") return "signal-" + why.signal.toUpperCase();
        if (Number.isInteger(why.code)) return "exit-" + String(why.code);
        return "exit-no-status";
    }
    if (via === "stdin-write") return "write-" + (why.code === undefined ? "unknown" : String(why.code).slice(0, 24));
    if (via === "stdout-end") return "stdout-end";
    return "no-status";
}

export function createPersistentShell({ binary, spawn, tempRoot = os.tmpdir(), maxInstances = 2, idleMs = DEFAULT_IDLE_MS, maxOutputBytes = DEFAULT_MAX_OUTPUT_BYTES }) {
    const instances = [];
    const stats = { spawns: 0, deaths: 0, timeouts: 0, cancels: 0, frames: 0 };
    let closed = false;

    const retire = (instance) => {
        const at = instances.indexOf(instance);
        if (at >= 0) instances.splice(at, 1);
        if (instance.idleTimer) clearTimeout(instance.idleTimer);
        try { instance.handle.kill?.(); } catch (error) { void error; }
        if (instance.work) { try { rmSync(instance.work, { recursive: true, force: true }); } catch (error) { void error; } }
    };

    const armIdle = (instance) => {
        if (instance.idleTimer) clearTimeout(instance.idleTimer);
        instance.idleTimer = setTimeout(() => { if (!instance.busy) retire(instance); }, idleMs);
        instance.idleTimer.unref?.();
    };

    const start = () => {
        const handle = spawn({ argv: [binary, "--noprofile", "--norc"], cwd: tempRoot, env: process.env });
        const work = mkdtempSync(path.join(tempRoot, "ps-"));
        const instance = { handle, work, busy: false, buffer: "", waiter: undefined, dead: false, envApplied: {}, idleTimer: undefined };
        handle.stdout?.on?.("data", (chunk) => {
            instance.buffer += chunk.toString("utf8");
            for (;;) {
                const match = MARKER.exec(instance.buffer);
                if (match === null) break;
                instance.buffer = instance.buffer.slice(match.index + match[0].length);
                const waiter = instance.waiter;
                instance.waiter = undefined;
                if (waiter) waiter({ kind: "marker", exitCode: Number(match[1]) });
            }
        });
        const finish = (why) => {
            if (instance.dead) return;
            instance.dead = true;
            stats.deaths += 1;
            // What killed the parent is the one thing this module cannot re-derive: the process
            // is gone and its answer went with it. Keep the witness so the caller can name it.
            instance.death = why;
            retire(instance);
            const waiter = instance.waiter;
            instance.waiter = undefined;
            if (waiter) waiter({ kind: "died", death: why });
        };
        handle.onExit?.((code, signal, failure) => finish({ via: "exit", code, signal, failure }));
        handle.stdout?.on?.("end", () => finish({ via: "stdout-end" }));
        instances.push(instance);
        stats.spawns += 1;
        return instance;
    };

    const pick = () => {
        const idle = instances.find((instance) => !instance.busy && !instance.dead);
        if (idle) return idle;
        if (instances.length < maxInstances) return start();
        return undefined;
    };

    const settle = (instance, outcome) => {
        instance.busy = false;
        if (outcome.kind === "marker") { armIdle(instance); return; }
        retire(instance);
    };

    const run = async ({ command, cwd, env = {}, timeoutMs, signal }) => {
        if (closed) return { busy: true, closed: true };
        const instance = pick();
        if (instance === undefined) return { busy: true };
        instance.busy = true;
        const outFile = path.join(instance.work, "out");
        const errFile = path.join(instance.work, "err");
        const script = "(" + envScript(env, instance.envApplied) + "cd -- " + shellQuote(posixPath(cwd)) + " && " + command + ") </dev/null >" + shellQuote(posixPath(outFile)) + " 2>" + shellQuote(posixPath(errFile)) + "; printf \"\\001%d\\002\" $?\n";
        const answer = await new Promise((resolve) => {
            let timer;
            const finish = (outcome) => { if (timer) clearTimeout(timer); signal?.removeEventListener?.("abort", onAbort); if (instance.waiter === finish) instance.waiter = undefined; resolve(outcome); };
            const onAbort = () => finish({ kind: "cancel" });
            if (signal?.aborted) { finish({ kind: "cancel" }); return; }
            instance.waiter = finish;
            signal?.addEventListener?.("abort", onAbort, { once: true });
            if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
                timer = setTimeout(() => finish({ kind: "timeout" }), Math.min(timeoutMs + 1000, 2_147_483_647));
                timer.unref?.();
            }
            try { instance.handle.stdin.write(script); } catch (error) { finish({ via: "stdin-write", code: error?.code }); }
        });
        if (answer.kind !== "marker") {
            if (answer.kind === "timeout") stats.timeouts += 1;
            if (answer.kind === "cancel") stats.cancels += 1;
            // A failed stdin write means the parent is gone and took the frame with it. Reporting
            // that as an ordinary value handed the executor a result with no exit code and no
            // output, which the host refuses wholesale; the caller has to be able to decline instead.
            const death = answer.kind === "died"
                ? answer.death
                : (answer.via === "stdin-write" ? { via: answer.via, code: answer.code } : undefined);
            settle(instance, answer);
            return { timedOut: answer.kind === "timeout", cancelled: answer.kind === "cancel", died: death !== undefined, death, exitCode: null, stdout: emptyStream(), stderr: emptyStream() };
        }
        instance.envApplied = { ...env };
        stats.frames += 1;
        settle(instance, answer);
        return { exitCode: answer.exitCode, stdout: readCapped(outFile, maxOutputBytes), stderr: readCapped(errFile, maxOutputBytes) };
    };

    const close = () => {
        closed = true;
        for (const instance of [...instances]) retire(instance);
    };

    return { run, close, stats: () => ({ ...stats, instances: instances.length }) };
}


