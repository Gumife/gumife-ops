import { statSync } from 'node:fs';
import { binaryFingerprint, capabilityVerdict, readCapability, writeCapability } from './capability-cache.js';
import { createResident } from './resident.js';
import { traceSpawn } from './spawn-trace.js';
import { exchange } from './transport.js';
import { recordFallback, recordFrame, recordPool } from './resident-health.js';
import { serviceSpawner } from './service-spawner.js';

const PROBE_MAX_BYTES = 8192;
// Sporadic use (a few calls an hour) would otherwise pay a ~450 ms rebuild on nearly every
// call; half an hour keeps the common interactive gap inside one process without pinning
// a process forever.
const IDLE_MS = 30 * 60 * 1000;
// A burst - a background job plus a foreground call, or two tool calls from one turn - used to
// wait on the single process until the first frame finished. These caps let another instance
// answer instead; the ceiling is memory, because each instance is a worker plus its host runner.
const MAX_INSTANCES = { bash: 3, file: 2 };
// An extra instance exists for the burst, not for the session: it leaves after a quiet
// window. Five minutes matches the common interactive gap, so a burst that re-uses the
// second instance a minute later does not re-pay its ~450 ms spawn (measured 2026-12-18:
// an idle-overflow re-spawn added ~500 ms to a concurrent file call in the host).
// The mechanism (armIdle on overflow) is covered by the resident-idle-reclaim and
// resident-burst real-worker suites on a spawn host; a source-level check in
// test/local/overflow-window.test.mjs pins the shipped value without adding a public export.
const OVERFLOW_IDLE_MS = 5 * 60 * 1000;

/** One resident per worker binary; the envelope carries the root, so sessions can share it. */
const pool = new Map();

function binaryKey(binary) {
    try {
        const stat = statSync(binary);
        return binary + '|' + String(stat.mtimeMs) + '|' + String(stat.size);
    }
    catch {
        return binary + '|missing';
    }
}

function textOf(collected, index = 0) {
    const read = collected?.stdout?.readFrom?.(index);
    return typeof read?.text === 'string' ? read.text : '';
}

/**
 * Decide once per binary and process whether the packed worker can serve a channel.
 *
 * Only a recorded yes is reused across restarts. A recorded no is reusable for `bash`
 * (the probe can actually answer no) but not for `serve`: a transient failure - EMFILE,
 * a probe timeout, a non-zero exit - is folded into `undefined`, and writing that down
 * once disabled the file channel until the worker binary changed. A failed probe now
 * writes nothing at all, so the next process asks again.
 *
 * @returns the fallback reason, or undefined when the channel is usable.
 */
async function decideCapabilities({ entry, needed, binary, spawnOnce, cwd }) {
    const fingerprint = binaryFingerprint(binary);
    const cached = readCapability({ binary, fingerprint });
    const answer = capabilityVerdict(cached, needed);
    // With no cache entry there is nothing to reuse: `capabilityVerdict` calls that a miss,
    // which used to make the bash channel "reuse" an answer nobody had ever given.
    const reuse = cached !== undefined && (answer === 'hit' || (answer === 'miss' && needed !== 'serve'));
    if (reuse) {
        entry.capabilities = cached;
        entry.probed = true;
        return 'capability-off';
    }
    entry.capabilities = await probeCapabilities({ binary, cwd, spawn: spawnOnce });
    if (entry.capabilities === undefined) {
        entry.probed = true;
        return 'probe-failed';
    }
    writeCapability({ binary, serve: true, bash: entry.capabilities?.bash, fingerprint });
    entry.probed = true;
    return entry.capabilities[needed] === true ? undefined : 'capability-off';
}
async function readAnswer(handle) {
    const outcome = await handle.done;
    return { exitCode: typeof outcome?.exitCode === 'number' ? outcome.exitCode : null, text: textOf(handle.collected) };
}

/**
 * Ask the binary whether it can serve frames. A binary that predates the resident mode
 * reads stdin until EOF, so probing is a real spawn with a closed stdin, never a guess.
 */
async function probeCapabilities({ binary, cwd, spawn }) {
    let handle;
    try {
        handle = spawn({
            argv: [binary, '--capabilities'],
            cwd,
            stdio: { stdin: 'ignore', stdout: { maxBytes: PROBE_MAX_BYTES }, stderr: { maxBytes: 4096 } },
            graceMs: 2000,
        });
    }
    catch (error) {
        traceSpawn({ argv: binary, probe: 'spawn-error', message: String(error) });
        return undefined;
    }
    try {
        const answer = await readAnswer(handle);
        if (answer.exitCode !== 0) {
            traceSpawn({ argv: binary, probe: 'exit ' + String(answer.exitCode) });
            return undefined;
        }
        const parsed = JSON.parse(answer.text);
        if (parsed?.serve !== true)
            traceSpawn({ argv: binary, probe: 'no-serve' });
        return parsed?.serve === true ? parsed : undefined;
    }
    catch (error) {
        // A probe that cannot even run is worth a trace line: without one, a client bug
        // looks exactly like a binary that predates the frame protocol.
        traceSpawn({ argv: binary, probe: 'error', message: String(error) });
        return undefined;
    }
}

function residentSpec({ binary, cwd }) {
    return {
        argv: [binary, '--serve'],
        cwd,
        stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
        graceMs: 1000,
    };
}

function entryFor(key) {
    let entry = pool.get(key);
    if (entry === undefined) {
        entry = { probed: false, capabilities: undefined, resident: undefined };
        pool.set(key, entry);
    }
    return entry;
}

/**
 * Add a discarded pool's counters to what this channel already reported.
 *
 * The counters live on the pool object, and the client throws that object away when the
 * pool hits the restart limit or fails a frame. Without folding them here, the one event
 * worth counting (six failures and a rebuild) would report zeroes, because the fresh pool
 * starts from zero.
 *
 * @param {object} entry - pool entry whose pool is about to be dropped.
 */
function foldCounters(entry) {
    const stats = entry?.resident?.stats?.();
    if (stats === undefined)
        return;
    const carried = entry.carried ?? { spawns: 0, deaths: 0, timeouts: 0, aborts: 0, restarts: 0 };
    carried.spawns += stats.spawns;
    carried.deaths += stats.deaths;
    carried.timeouts += stats.timeouts;
    carried.aborts += stats.aborts;
    carried.restarts += stats.restartLimit;
    entry.carried = carried;
}

/**
 * The pool counters for the channel a call just used, so a burst leaves a number behind.
 * @param {object} entry - pool entry.
 * @returns {object|undefined} instances/peak/busy, or undefined when no process was started.
 */
function poolCounters(entry) {
    const stats = entry?.resident?.stats?.();
    if (stats === undefined)
        return undefined;
    // Spawns, deaths and restarts exist in the pool and had no reader: a channel that
    // rebuilds its worker every few calls looked exactly like a healthy one.
    const carried = entry.carried ?? { spawns: 0, deaths: 0, timeouts: 0, aborts: 0, restarts: 0 };
    return {
        instances: stats.instances,
        peak: stats.peak,
        busy: stats.busy,
        spawns: carried.spawns + stats.spawns,
        deaths: carried.deaths + stats.deaths,
        timeouts: carried.timeouts + stats.timeouts,
        aborts: carried.aborts + stats.aborts,
        restarts: carried.restarts + stats.restartLimit,
    };
}

/**
 * One file call through the resident worker when the binary supports it and the
 * operator did not turn it off. Anything unexpected falls back to the one-shot exchange,
 * because a slower answer is always preferable to a wrong one.
 */
export async function callWorker(options) {
    const { subprocess, binary, cwd, spec, input, timeoutMs, graceMs, signal, config, spawn, onSpawn, enabled = true, channel = 'file' } = options;
    if (!enabled) {
        recordFallback(channel, 'disabled');
        return exchange(subprocess, spec, onSpawn);
    }
    if (config?.residentWorker === 'off') {
        recordFallback(channel, 'config-off');
        return exchange(subprocess, spec, onSpawn);
    }
    // A command and a file operation must not share a process: one slow command
    // would otherwise sit in front of every file call in the same queue.
    const key = channel + '|' + binaryKey(binary);
    // A worker that speaks frames is not automatically a worker that runs commands: the
    // packaged 0.6.0 payload serves files but has no bash tool, so each channel states
    // which capability it needs and falls back to the host path when it is missing.
    const needed = channel === 'bash' ? 'bash' : 'serve';
    const entry = entryFor(key);
    // Why this call fell back, decided where the answer comes from rather than guessed later.
    let why;
    // undefined capabilities means "not capable", so the probe result needs its own flag;
    // otherwise every call would pay the probe spawn again.
    // The host hands over a class instance: calling spawn detached throws inside the service and
    // the probe would fail silently, so the method is bound once here and reused for both paths.
    const spawnOnce = serviceSpawner(subprocess, spawn);
    // One probe per binary per process, even when several calls arrive together: the pool
    // exists for bursts, and N simultaneous first calls used to mean N probe spawns and N
    // read-modify-write rounds over the same cache file.
    if (!entry.probed) {
        entry.probing ??= decideCapabilities({ entry, needed, binary, spawnOnce, cwd });
        why = await entry.probing;
    }
    if (!entry.capabilities || entry.capabilities[needed] !== true) {
        recordFallback(channel, why ?? 'capability-off');
        return exchange(subprocess, spec, onSpawn);
    }
    if (entry.resident === undefined) {
        entry.resident = createResident({
            spawn: (next) => { onSpawn?.(); return spawnOnce(next); },
            spec: residentSpec({ binary, cwd }),
            idleMs: IDLE_MS,
            maxInstances: MAX_INSTANCES[channel] ?? 1,
            overflowIdleMs: OVERFLOW_IDLE_MS,
            // A pool that changes width without a frame used to leave the snapshot saying the old
            // number: retirement was invisible, so `instances` could not be trusted.
            onInstances: () => {
                if (entry.resident === undefined)
                    return;
                const counters = poolCounters(entry);
                if (counters !== undefined)
                    recordPool(channel, counters);
            },
        });
    }
    let result;
    try {
        result = await entry.resident.request(input, { timeoutMs, graceMs, signal });
    }
    catch (error) {
        // A frame that cannot even be written is a client fault, and it is exactly the shape
        // of the bug that silently disabled this path once already: report it, use the host path.
        recordFallback(channel, 'frame-error');
        traceSpawn({ argv: binary, event: 'resident-frame-error', message: String(error) });
        foldCounters(entry);
        entry.resident.close();
        entry.resident = undefined;
        return exchange(subprocess, spec, onSpawn);
    }
    // Every instance is mid-frame: take the host path rather than queue behind work this
    // call did not ask for.
    if (result.busy === true) {
        recordFallback(channel, 'busy');
        recordPool(channel, poolCounters(entry));
        return exchange(subprocess, spec, onSpawn);
    }
    if (result.restartLimit) {
        recordFallback(channel, 'restart-limit');
        foldCounters(entry);
        entry.resident.close();
        entry.resident = undefined;
        return exchange(subprocess, spec, onSpawn);
    }
    // A frame that timed out or was aborted still used the resident path; only a served
    // answer clears the degraded mark.
    if (result.interrupted !== true)
        recordFrame(channel);
    recordPool(channel, poolCounters(entry));
    return result;
}

/** Aggregate counters for diagnostics: spawns paid, frames served, retirements. */
export function residentStats() {
    const out = { workers: pool.size, spawns: 0, frames: 0, timeouts: 0, deaths: 0, aborts: 0, failures: 0, restartLimit: 0, idleCloses: 0, busy: 0 };
    for (const entry of pool.values()) {
        const stats = entry.resident?.stats?.();
        if (stats === undefined) continue;
        for (const [name, value] of Object.entries(stats))
            if (typeof value === 'number') out[name] = (out[name] ?? 0) + value;
    }
    return out;
}

/** Terminate every resident process; the next call probes and starts a fresh one. */
export function closeResidents() {
    for (const entry of pool.values())
        entry.resident?.close?.();
    pool.clear();
}
