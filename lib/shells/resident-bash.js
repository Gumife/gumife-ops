/**
 * Run a shell command inside the resident worker instead of paying a fresh
 * host runner per call.
 *
 * The worker is not a shared shell: every call spawns its own command process,
 * so no state (cwd, exported variables, functions) survives between calls. What
 * the resident process saves is the host per-spawn runner tax, measured at about
 * 345 ms of a 436 ms `bash -c true`.
 *
 * @module dsh-ops/shells/resident-bash
 */
import { mkdtempSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { callWorker } from '../execution/resident-client.js';
import { recordFallback } from '../execution/resident-health.js';
import { traceSpawn } from '../execution/spawn-trace.js';
import { SHELL_STREAM_CHARS } from '../result-budget.js';

// Derived, not copied: `result-budget.js` owns these output budgets precisely because
// the same number used to live in three files, and this one is 2 x INLINE_BUDGET_CHARS.
const STREAM_CAP = SHELL_STREAM_CHARS;
const FRAME_GRACE_MS = 5000;
const FRAME_CEILING_MS = 600_000;
const CHANNEL = 'bash';
const OUTPUT_BUDGET = 128 * 1024;
// A background job owns its lifetime, so its frame carries the largest deadline the
// protocol accepts instead of a made-up one: the client must not end a job it did not start.
const NO_DEADLINE_MS = 2_147_483_647;
// A worker that cannot start the interpreter answers the frame normally, with this
// exit code and one cygwin startup line (measured on Windows inside the ops sandbox
// job: `NtCreateDirectoryObject(\BaseNamedObjects\msys-2.0S5-...): 0xC0000022`).
// It is a property of the host chain, not of the command, so it is remembered per
// binary and the caller falls back to the host one-shot path instead of paying the
// failing frame on every call.
const INTERPRETER_CRASH = -1073741502;
const INTERPRETER_CRASH_MARKER = /NtCreateDirectoryObject/i;
// The startup crash belongs to a moment, not to the binary forever: the MSYS named object it
// collided with goes away with the process that owned it. A permanent blacklist turned one bad
// minute into a slow path for the rest of the host process.
const INTERPRETER_BROKEN_TTL_MS = 10 * 60 * 1000;
const interpreterBroken = new Map();

/**
 * True when the worker answered, but the command interpreter died in its own
 * startup: the answer is a real answer to a command that never ran.
 * @param {object} answer - mapped resident answer.
 * @returns {boolean} whether the crash signature matches.
 */
export function interpreterCrashed(answer) {
    return answer?.exitCode === INTERPRETER_CRASH && INTERPRETER_CRASH_MARKER.test(answer?.stderr?.text ?? '');
}

function lines(text) {
    if (text === '')
        return 0;
    return text.split(/\n/).length - (text.endsWith('\n') ? 1 : 0);
}

function streamOf(raw) {
    const text = typeof raw?.text === 'string' ? raw.text : '';
    const bytesTotal = Number.isFinite(raw?.bytesTotal) ? raw.bytesTotal : Buffer.byteLength(text);
    return {
        text,
        truncated: raw?.truncated === true,
        ...(typeof raw?.spillPath === 'string' ? { spillPath: raw.spillPath } : {}),
        bytes: Buffer.byteLength(text),
        bytesTotal,
        lines: lines(text),
    };
}

/**
 * Map the worker answer onto the value shape the host subprocess path produces,
 * so the projection above it never learns which path ran the command.
 * @param {object} result - resident or one-shot exchange result.
 * @returns {object} the shell value.
 */
export function mapResidentBash(result) {
    const value = result?.value;
    if (value === undefined || result?.invalid !== undefined) {
        const cancelled = result?.cancelled === true;
        const interrupted = result?.interrupted === true;
        return {
            ...(cancelled
                ? { cancelled: true }
                : interrupted
                    ? { timedOut: true }
                    : { error: 'EXECUTOR_UNAVAILABLE: the resident worker did not answer; no command result was produced.' }),
            stdout: streamOf(undefined),
            stderr: streamOf({ text: result?.stderr ?? '' }),
        };
    }
    if (value.status === 'error') {
        const message = typeof value.error?.message === 'string' ? value.error.message : 'The command could not be started.';
        return { error: message, stdout: streamOf(undefined), stderr: streamOf(undefined) };
    }
    return {
        ...(Number.isFinite(value.exitCode) ? { exitCode: value.exitCode } : {}),
        ...(value.timedOut === true ? { timedOut: true } : {}),
        stdout: streamOf(value.stdout),
        stderr: streamOf(value.stderr),
    };
}

/**
 * One reusable runner for every command of this process.
 * @param {object} options - host subprocess service, worker binary and config.
 * @returns {{ run: Function }} the runner.
 */
export function createResidentBash({ subprocess, binary, workdir, config, spawn, call = callWorker, brokenTtlMs = INTERPRETER_BROKEN_TTL_MS }) {
    let spillDir;
    let counter = 0;

    // The directory and file names match the host spill shape on purpose: the
    // existing retention pass only deletes files it can prove are ours.
    function spillFile(stream) {
        try {
            spillDir ??= mkdtempSync(path.join(os.tmpdir(), 'dsh-subprocess-'));
            counter += 1;
            const name = 'dsh-subprocess-' + process.pid + '-' + counter + '-' + randomBytes(6).toString('hex') + '-' + stream + '.log';
            return path.join(spillDir, name);
        }
        catch {
            // A spill file is an optimisation: without one the answer is truncated,
            // which is honest and never a reason to fail the command.
            return undefined;
        }
    }

    return {
        /**
         * Run one command. The frame carries the whole request; the worker answers one
         * line and stays alive for the next call.
         */
        async run({ argv, env, cwd: commandCwd, timeoutMs, signal }) {
            // 0 means "no deadline": a background job owns its own lifetime.
            const budgetMs = Number.isFinite(timeoutMs) ? timeoutMs : 0;
            const frameMs = budgetMs > 0 ? Math.min(budgetMs + FRAME_GRACE_MS, FRAME_CEILING_MS) : NO_DEADLINE_MS;
            const stdoutSpill = spillFile('stdout');
            const stderrSpill = spillFile('stderr');
            const request = {
                root: workdir,
                scope: 'bash',
                tool: 'bash',
                args: {
                    argv,
                    cwd: commandCwd ?? workdir,
                    ...(env ? { env } : {}),
                    timeoutMs: budgetMs,
                    maxBytes: STREAM_CAP,
                    ...(stdoutSpill ? { stdoutSpill } : {}),
                    ...(stderrSpill ? { stderrSpill } : {}),
                },
            };
            // Built here rather than through workerEnvelope: that helper clamps the
            // deadline to ten minutes, which would end a background job early.
            const input = JSON.stringify({ version: 1, requestId: randomUUID(), component: 'bash',
                budget: { timeoutMs: frameMs, maxBytes: OUTPUT_BUDGET }, request });
            const spec = {
                argv: [binary],
                cwd: workdir,
                stdio: {
                    stdin: { data: input },
                    stdout: { maxBytes: 1024 * 1024 },
                    stderr: { maxBytes: 16 * 1024 },
                },
                graceMs: 1000,
                ...(signal ? { signal } : {}),
            };
            const brokenSince = interpreterBroken.get(binary);
            if (brokenSince !== undefined && Date.now() - brokenSince < brokenTtlMs) {
                recordFallback('bash', 'interpreter-broken');
                return { unsupported: true, reason: 'interpreter-broken' };
            }
            interpreterBroken.delete(binary);
            // Concurrency belongs to the pool, not to this object: a second command opens a
            // second worker instance (up to the channel cap) and a call that finds the cap
            // reached comes back busy, which the client turns into the host one-shot path.
            const result = await call({
                subprocess, binary, cwd: workdir, spec, input,
                timeoutMs: frameMs, graceMs: 1000, signal, config, spawn,
                channel: CHANNEL,
            });
            const answer = mapResidentBash(result);
            if (interpreterCrashed(answer)) {
                interpreterBroken.set(binary, Date.now());
                // Measured, not enforced: this is the one fact that explains why the
                // resident path answered nothing faster than the host path it replaced.
                traceSpawn({ component: 'bash', event: 'resident-unsupported', reason: 'interpreter-crash',
                    binary, exitCode: answer.exitCode });
                recordFallback('bash', 'interpreter-crash');
                return { ...answer, unsupported: true, reason: 'interpreter-crash' };
            }
            return answer;
        },
    };
}
