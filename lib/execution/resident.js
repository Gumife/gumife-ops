import { record } from './boundary.js';

const STDERR_CAP = 16 * 1024;
const READ_CAP = 4 * 1024 * 1024;
// setTimeout stores its delay in a signed 32-bit int: anything larger wraps and fires
// after one millisecond. A no-deadline frame (the protocol's 2^31-1, plus a grace) landed
// exactly there and made every command with no configured timeout fail instantly.
const MAX_TIMER_MS = 2_147_483_647;

/**
 * Long-lived worker processes that answer one NDJSON frame at a time.
 *
 * The worker enforces the per-frame deadline itself and exits nonzero when it fires.
 * This client therefore watches the two other ways a frame can end without an answer:
 * the process dying (its exit code travels with the frame) and the process going
 * quiet (the client guard terminates it and the frame reports as interrupted).
 * Neither is ever reported as a completed operation.
 *
 * One process per instance answers strictly in order. A second instance is started only
 * when every live one is mid-frame and the caller allows it, because a single queue put a
 * background job in front of every later command: a twelve second `sleep` made an
 * unrelated `echo` wait the whole twelve seconds. `maxInstances` caps that growth and a
 * frame that finds the cap reached reports `busy` so the caller can take the host path
 * instead of waiting behind work it did not ask for.
 *
 * @param {object} options - spawn adapter, spec, failure and idle limits.
 * @returns {object} request/stats/close facade.
 */
export function createResident({ spawn, spec, maxConsecutiveFailures = 5, idleMs = 0, maxInstances = 1, overflowIdleMs = 0, onInstances }) {
    /** Report the pool width after it changed; the health snapshot is otherwise written only by frames. */
    const announce = () => { try { onInstances?.(); } catch { /* accounting never breaks a frame */ } };
    const live = new Set();
    let consecutiveFailures = 0;
    const stats = { spawns: 0, frames: 0, timeouts: 0, deaths: 0, aborts: 0, failures: 0, restartLimit: 0, idleCloses: 0, busy: 0, instances: 0, peak: 0 };

    function disarmIdle(state) {
        if (state.idleTimer !== undefined) {
            clearTimeout(state.idleTimer);
            state.idleTimer = undefined;
        }
    }

    /** Reclaim an idle process so a quiet session does not pin a runner forever. */
    function armIdle(state) {
        disarmIdle(state);
        if (!(idleMs > 0) || state.dead)
            return;
        // An overflow instance exists for a burst, not for the session: it leaves sooner so
        // the extra runner memory is paid only while the burst lasts.
        const window = state.overflow && overflowIdleMs > 0 ? overflowIdleMs : idleMs;
        state.idleTimer = setTimeout(() => {
            state.idleTimer = undefined;
            if (state.dead || state.pending)
                return;
            stats.idleCloses += 1;
            retire(state);
        }, window);
        state.idleTimer.unref?.();
    }

    function start() {
        const handle = spawn(spec);
        const state = { handle, buffer: '', stderr: '', dead: false, exitCode: null, pending: undefined, idleTimer: undefined, overflow: live.size > 0 };
        live.add(state);
        stats.spawns += 1;
        // Peak, not current: a burst that already reclaimed still says how wide it grew.
        stats.instances = live.size;
        if (live.size > stats.peak)
            stats.peak = live.size;
        announce();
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
            // A process that goes away without retire() asking is a death, whether it died
            // mid-frame or between calls: either way the operator paid a spawn for it. Counting
            // it here rather than in the frame that noticed keeps it counted exactly once.
            if (!state.dead)
                stats.deaths += 1;
            state.dead = true;
            state.exitCode = typeof outcome?.exitCode === 'number' ? outcome.exitCode : null;
            live.delete(state);
            stats.instances = live.size;
            announce();
            disarmIdle(state);
            settle(state, { kind: 'died', exitCode: state.exitCode, signal: outcome?.signal ?? null });
        }, (error) => {
            if (!state.dead)
                stats.deaths += 1;
            state.dead = true;
            live.delete(state);
            // The rejection path removed the instance too: leaving the count alone made it drift up.
            stats.instances = live.size;
            announce();
            disarmIdle(state);
            settle(state, { kind: 'died', exitCode: null, reason: String(error?.message ?? error) });
        });
        return state;
    }

    function settle(state, outcome) {
        const pending = state.pending;
        state.pending = undefined;
        if (!pending)
            return;
        if (pending.timer !== undefined)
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
        disarmIdle(state);
        live.delete(state);
        stats.instances = live.size;
        // The pool width reaches disk here, not when the process is reaped: a terminate that
        // hangs would otherwise leave the snapshot at the old width while the pool says 0 - the
        // snapshot lying about the one number an operator looks at. The exit path announces the
        // same width again, which the change check turns into a no-op.
        announce();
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

    /** An idle live process, a freshly started one while the cap allows it, or nothing. */
    function pick() {
        for (const state of live)
            if (!state.dead && !state.pending)
                return state;
        if (live.size < maxInstances)
            return start();
        return undefined;
    }

    function frame(text, options = {}) {
        const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 300_000;
        const graceMs = Number.isFinite(options.graceMs) ? options.graceMs : 1000;
        // No timer for a no-deadline frame: arming one either overflows (instant fire) or has
        // to invent a deadline the caller never set. Cancellation still retires the process.
        const waitMs = timeoutMs > 0 ? Math.min(timeoutMs + graceMs, MAX_TIMER_MS) : 0;
        const signal = options.signal;
        if (signal?.aborted)
            return { outcome: Promise.resolve({ kind: 'aborted' }) };
        const state = pick();
        if (state === undefined) {
            stats.busy += 1;
            return { outcome: Promise.resolve({ kind: 'busy' }) };
        }
        disarmIdle(state);
        // The worker writes diagnostics to its own stderr, and a long-lived process keeps
        // writing them for as long as it lives. Reporting the whole history as this frame's
        // stderr blamed a failing command for warnings an earlier frame produced.
        state.stderr = '';
        stats.frames += 1;
        const outcome = new Promise((resolve) => {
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
            const finish = (next) => {
                signal?.removeEventListener?.('abort', onAbort);
                resolve(next);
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
        return { outcome, state };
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
        const started = frame(text, options);
        const outcome = await started.outcome;
        const state = started.state;
        if (state !== undefined)
            armIdle(state);
        // The cap, not a failure: the caller takes the host path and this process keeps
        // serving whatever it already holds.
        if (outcome.kind === 'busy')
            return { busy: true };
        // Cancellation and expiry are different facts: one was asked for, the other was not.
        if (outcome.kind === 'aborted')
            return failed(outcome, { cancelled: true });
        if (outcome.kind === 'timeout')
            return failed(outcome);
        if (outcome.kind === 'died')
            return failed(outcome);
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
            retire(state);
        }
        consecutiveFailures = 0;
        return { exitCode: 0, interrupted: false, readers: true, lossy: false, stderr: '', value };
    }

    return {
        /** One frame per instance at a time; instances never share a process. */
        request(text, options) {
            return exchange(text, options);
        },
        stats: () => ({ ...stats, instances: live.size }),
        close() {
            for (const state of [...live])
                retire(state);
        },
    };
}
