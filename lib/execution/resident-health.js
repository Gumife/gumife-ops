/** Where the resident path stands, per channel, in one place.
 *
 * Three failures in two days were silent: a capability verdict read as "no" and disabled
 * the shell channel for good, a frame timer overflowed and failed every no-deadline command,
 * and a spawn method called detached turned the whole optimisation off. None of them
 * changed an answer, so nothing in the results said "you are on the slow path now".
 * These counters give that statement a source: the shell result carries it when it falls
 * back, and `dsh-ops resident` prints the whole picture for the operator.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { dshHome } from '../paths.js';

const STARTED_AT = new Date().toISOString();
const channels = new Map();
/**
 * How often a served frame is allowed to rewrite the snapshot.
 *
 * A fallback is rare and always written; a frame is the hot path (tens per second in a
 * batch), so rewriting the file on every one would turn diagnostics into I/O. The clock is
 * exported so a test can drive it instead of sleeping for five seconds.
 */
export const PERSIST = { frameMs: 5000 };
let lastPersist = 0;

/** A test process must not write the operator's real state directory. */
function inTestProcess(env, argv1) {
    if (typeof env.NODE_TEST_CONTEXT === 'string' && env.NODE_TEST_CONTEXT !== '')
        return true;
    const entry = argv1 === undefined ? process.argv[1] : argv1;
    return typeof entry === 'string' && /\.test\.(mjs|cjs|js|ts)$/.test(entry);
}

/** Where the snapshot lives; undefined means "not recorded", which is the off switch. */
export function healthFile(env = process.env, argv1) {
    const explicit = env.DSH_OPS_RESIDENT_HEALTH;
    if (explicit === 'off')
        return undefined;
    if (typeof explicit === 'string' && explicit !== '')
        return explicit;
    if (inTestProcess(env, argv1))
        return undefined;
    return join(dshHome(env), 'dsh-ops', 'resident-health.json');
}

function slot(channel) {
    let state = channels.get(channel);
    if (state === undefined) {
        state = { path: undefined, frames: 0, fallbacks: 0, reasons: {}, lastReason: undefined, lastAt: undefined, instances: undefined, peak: undefined, busy: undefined };
        channels.set(channel, state);
    }
    return state;
}

function persist() {
    const file = healthFile();
    if (file === undefined)
        return;
    lastPersist = Date.now();
    try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(healthSnapshot(), null, 2) + '\n', 'utf8');
    }
    catch {
        // Recording is a diagnostic: a read-only state directory must never fail a call.
    }
}

/**
 * A frame the parent shell answered.
 *
 * Two fast paths serve the same channel: a resident worker and a parent shell kept alive between
 * calls. Only the worker used to report, so a host running the parent looked idle in the snapshot -
 * and the doctor called it a one-shot fallback. The path string names which one answered last.
 * @param {string} channel - bash or file.
 */
export function recordParentFrame(channel) {
    const state = slot(channel);
    const moved = state.path !== 'parent';
    state.path = 'parent';
    state.frames += 1;
    if (moved || Date.now() - lastPersist >= PERSIST.frameMs)
        persist();
}
/** A frame the resident worker answered: the fast path is in use for this channel. */
export function recordFrame(channel) {
    const state = slot(channel);
    const moved = state.path !== 'resident';
    state.path = 'resident';
    state.frames += 1;
    if (moved || Date.now() - lastPersist >= PERSIST.frameMs)
        persist();
}

/**
 * How wide the pool is right now, how wide it ever got, and how often the cap was hit.
 *
 * A served frame says the fast path is on; these say whether a burst spawned extra
 * processes and whether the ceiling turned calls away. Without them an operator can only
 * count processes in a task manager.
 *
 * @param {string} channel - file or bash.
 * @param {object} counters - instances, peak and busy as read from the pool.
 */
export function recordPool(channel, counters) {
    if (counters === undefined)
        return;
    const state = slot(channel);
    for (const name of ['instances', 'peak', 'busy', 'spawns', 'deaths', 'timeouts', 'aborts', 'restarts']) {
        const value = counters[name];
        if (!Number.isFinite(value))
            continue;
        state[name] = value;
    }
    // A pool change is as frequent as a frame, so it follows the frame rule: at most one
    // write per window. An empty pool is the exception — a retirement is exactly what an
    // operator looks for, and it must not wait for the window to close. A change recorded
    // inside the window is written by the next frame that closes it; nothing schedules a
    // write on its own, so a channel that goes fully idle after the change keeps the older
    // numbers until it is used again.
    if (counters.instances === 0 || Date.now() - lastPersist >= PERSIST.frameMs)
        persist();
}

/** A call that had to fall back to the host one-shot path, and why. */
export function recordFallback(channel, reason) {
    const state = slot(channel);
    state.path = 'one-shot';
    state.fallbacks += 1;
    // The reason is a machine code the operator reads; a caller that forgets one must not
    // write the literal string "undefined" into the snapshot.
    const key = typeof reason === 'string' && reason.trim() !== '' ? reason : 'unknown';
    state.reasons[key] = (state.reasons[key] ?? 0) + 1;
    state.lastReason = key;
    state.lastAt = new Date().toISOString();
    persist();
}

/** The current picture, safe to print or persist. */
export function healthSnapshot() {
    const out = {};
    for (const [channel, state] of channels) {
        out[channel] = {
            path: state.path ?? 'unused',
            frames: state.frames,
            fallbacks: state.fallbacks,
            reasons: { ...state.reasons },
            ...(state.instances === undefined ? {} : { instances: state.instances, peak: state.peak ?? 0, busy: state.busy ?? 0 }),
            ...(state.spawns === undefined ? {} : { spawns: state.spawns, deaths: state.deaths ?? 0, timeouts: state.timeouts ?? 0, aborts: state.aborts ?? 0, restarts: state.restarts ?? 0 }),
            ...(state.lastReason === undefined ? {} : { lastReason: state.lastReason, lastAt: state.lastAt }),
        };
    }
    return { at: new Date().toISOString(), startedAt: STARTED_AT, pid: process.pid, channels: out };
}

/** The reason this channel is on the slow path right now, or undefined when it is not. */
export function degraded(channel) {
    const state = channels.get(channel);
    return state?.path === 'one-shot' && state.lastReason !== undefined ? state.lastReason : undefined;
}

/** Forget everything; the next call records from scratch. */
export function resetHealth() {
    channels.clear();
    // The write window is state too: leaving it set meant a reset snapshot still had its first
    // change throttled away, so a caller that reset to start from nothing got nothing written.
    lastPersist = 0;
}
