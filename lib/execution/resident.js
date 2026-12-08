import { record } from './boundary.js';

const STDERR_CAP = 16 * 1024;
const READ_CAP = 4 * 1024 * 1024;
// setTimeout stores its delay in a signed 32-bit int: anything larger wraps and fires
// after one millisecond. A no-deadline frame (the protocol's 2^31-1, plus a grace) landed
// exactly there and made every command with no configured timeout fail instantly.
const MAX_TIMER_MS = 2_147_483_647;

/**
 * A long-lived worker process that answers one NDJSON frame at a time.
 *
 * The worker enforces the per-frame deadline itself and exits nonzero when it fires.
 * This client therefore watches the two other ways a frame can end without an answer:
 * the process dying (its exit code travels with the frame) and the process going
 * quiet (the client guard terminates it and the frame reports as interrupted).
 * Neither is ever reported as a completed operation.
 */
export function createResident({ spawn, spec, maxConsecutiveFailures = 5, idleMs = 0 }) {
    let child;
    let queue = Promise.resolve();
    let consecutiveFailures = 0;
    let idleTimer;
    const stats = { spawns: 0, frames: 0, timeouts: 0, deaths: 0, aborts: 0, failures: 0, restartLimit: 0, idleCloses: 0 };

    function disarmIdle() {
        if (idleTimer !== undefined) {
            clearTimeout(idleTimer);
            idleTimer = undefined;
        }
    }

    /** Reclaim an idle process so a quiet session does not pin a runner forever. */
    function armIdle() {
        disarmIdle();
        if (!(idleMs > 0) || !child)
            return;
        idleTimer = setTimeout(() => {
            idleTimer = undefined;
            if (!child || child.pending)
                return;
            stats.idleCloses += 1;
            retire(child);
        }, idleMs);
        idleTimer.unref?.();
    }

    function start() {
        const handle = spawn(spec);
        const state = { handle, buffer: '', stderr: '', dead: false, exitCode: null, pending: undefined };
        stats.spawns += 1;
        handle.stdout?.on('data', (chunk) => {
            state.buffer += chunk.toString('utf8');
            if (state.buffer.length > READ_CAP)
                state.buffer = state.buffer.slice(-1024 * 1024);
            drain(state);
        });
        handle.stderr?.on('data', (chunk) => {
            if (state.stderr.length < STDERR_CAP)
                state.stderr += chunk.toString('utf8').slice(0, STDERR_CAP - state.stderr.length);
        });
        Promise.resolve(handle.done).then((outcome) => {
            state.dead = true;
            state.exitCode = typeof outcome?.exitCode === 'number' ? outcome.exitCode : null;
            settle(state, { kind: 'died', exitCode: state.exitCode, signal: outcome?.signal ?? null });
        }, (error) => {
            state.dead = true;
            settle(state, { kind: 'died', exitCode: null, reason: String(error?.message ?? error) });
        });
        return state;
    }

    function settle(state, outcome) {
        const pending = state.pending;
        state.pending = undefined;
        if (!pending)
            return;
        clearTimeout(pending.timer);
        pending.resolve(outcome);
    }

    function drain(state) {
        let index = state.buffer.indexOf('\n');
        while (index >= 0) {
            const line = state.buffer.slice(0, index);
            state.buffer = state.buffer.slice(index + 1);
            if (line.trim() !== '' && state.pending)
                settle(state, { kind: 'answer', line });
            index = state.buffer.indexOf('\n');
        }
    }

    function retire(state) {
        if (child === state)
            child = undefined;
        if (state.dead)
            return;
        state.dead = true;
        try {
            state.handle.terminate?.();
        }
        catch {
            // A terminate that throws has already lost the handle; nothing to report.
        }
    }

    function frame(text, options = {}) {
        const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 300_000;
        const graceMs = Number.isFinite(options.graceMs) ? options.graceMs : 1000;
        // No timer for a no-deadline frame: arming one either overflows (instant fire) or has
        // to invent a deadline the caller never set. Cancellation still retires the process.
        const waitMs = timeoutMs > 0 ? Math.min(timeoutMs + graceMs, MAX_TIMER_MS) : 0;
        const signal = options.signal;
        if (signal?.aborted)
            return Promise.resolve({ kind: 'aborted' });
        disarmIdle();
        if (!child || child.dead)
            child = start();
        const state = child;
        stats.frames += 1;
        return new Promise((resolve) => {
            // A frame already written cannot be withdrawn, so cancellation retires the
            // process and reports the frame as interrupted rather than pretending it stopped.
            const onAbort = () => {
                stats.aborts += 1;
                retire(state);
                settle(state, { kind: 'aborted', stderr: state.stderr });
            };
            const timer = waitMs > 0 ? setTimeout(() => {
                stats.timeouts += 1;
                retire(state);
                settle(state, { kind: 'timeout', stderr: state.stderr });
            }, waitMs) : undefined;
            signal?.addEventListener?.('abort', onAbort, { once: true });
            const finish = (outcome) => {
                signal?.removeEventListener?.('abort', onAbort);
                resolve(outcome);
            };
            state.pending = { resolve: finish, timer };
            try {
                state.handle.stdin.write(text.endsWith('\n') ? text : text + '\n');
            }
            catch (error) {
                retire(state);
                settle(state, { kind: 'died', exitCode: null, reason: String(error?.message ?? error), stderr: state.stderr });
            }
        });
    }

    function failed(outcome, extra) {
        consecutiveFailures += 1;
        stats.failures += 1;
        const limited = consecutiveFailures > maxConsecutiveFailures;
        if (limited)
            stats.restartLimit += 1;
        return {
            exitCode: outcome.kind === 'answer' ? 0 : outcome.exitCode ?? null,
            interrupted: outcome.kind === 'timeout' || outcome.kind === 'aborted',
            readers: true,
            lossy: false,
            stderr: outcome.stderr ?? '',
            ...(limited ? { restartLimit: true } : {}),
            ...extra,
        };
    }

    async function exchange(text, options = {}) {
        const outcome = await frame(text, options);
        armIdle();
        // Cancellation and expiry are different facts: one was asked for, the other was not.
        if (outcome.kind === 'aborted')
            return failed(outcome, { cancelled: true });
        if (outcome.kind === 'timeout') {
            return failed(outcome);
        }
        if (outcome.kind === 'died') {
            stats.deaths += 1;
            return failed(outcome);
        }
        let value;
        try {
            value = JSON.parse(outcome.line);
        }
        catch {
            return failed({ kind: 'answer' }, { invalid: 'json' });
        }
        if (!record(value))
            return failed({ kind: 'answer' }, { invalid: 'shape' });
        // A frame timeout is answered in band, then the process exits on purpose. Retiring here
        // keeps the next frame off a dying pipe instead of paying a client-side timeout for it.
        if (value.error?.code === 'TIMEOUT') {
            stats.timeouts += 1;
            retire(child);
        }
        consecutiveFailures = 0;
        return { exitCode: 0, interrupted: false, readers: true, lossy: false, stderr: '', value };
    }

    return {
        /** One frame at a time: the worker answers in order and never interleaves. */
        request(text, options) {
            const run = queue.then(() => exchange(text, options));
            queue = run.then(() => undefined, () => undefined);
            return run;
        },
        stats: () => ({ ...stats }),
        close() {
            disarmIdle();
            if (child)
                retire(child);
        },
    };
}

