/** A live view of the resident worker: one line per change, a heartbeat when nothing moves. */
import { readFileSync } from 'node:fs';
import { healthFile } from '../execution/resident-health.js';
import { channelPathKind } from './shape.js';

const pad = (value, width) => String(value).padStart(width);
const delta = (current, previous) => {
    if (previous === undefined || current === previous)
        return '';
    const change = current - previous;
    return '(' + (change > 0 ? '+' : '') + String(change) + ')';
};

function readSnapshot(file) {
    if (file === undefined)
        return { missing: 'no health file path in this process' };
    try {
        return { value: JSON.parse(readFileSync(file, 'utf8')) };
    }
    catch (error) {
        return { missing: error?.code === 'ENOENT' ? 'no snapshot yet' : String(error?.message ?? error) };
    }
}

function clock(now) {
    const date = new Date(now);
    return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => pad(part, 2)).join(':');
}

/** One line per channel: the path, the counters, and what moved since the last line. */
function lineFor(snapshot, previous, stamp) {
    const channels = snapshot?.channels ?? {};
    const names = Object.keys(channels);
    if (names.length === 0)
        return stamp + '  (snapshot records no channel)';
    const parts = names.map((name) => {
        const state = channels[name] ?? {};
        const before = previous?.channels?.[name] ?? {};
        const kind = channelPathKind(state.path);
        const path = kind === 'resident' ? 'resident' : kind === 'parent' ? 'parent' : kind === 'one-shot' ? 'ONE-SHOT' : 'unused';
        const counters = ' f' + String(state.frames ?? 0) + delta(state.frames, before.frames)
            + ' d' + String(state.deaths ?? 0) + delta(state.deaths, before.deaths)
            + ' a' + String(state.aborts ?? 0) + delta(state.aborts, before.aborts)
            + ' t' + String(state.timeouts ?? 0) + delta(state.timeouts, before.timeouts)
            + ' r' + String(state.restarts ?? 0) + delta(state.restarts, before.restarts)
            + ' inst ' + String(state.instances ?? 1) + '/' + String(state.peak ?? 1);
        return name + ' ' + path + counters;
    });
    return stamp + '  ' + parts.join(' | ');
}

/** Something changed when any counter, path or instance count differs. */
function signature(snapshot) {
    return JSON.stringify(snapshot?.channels ?? null);
}

/**
 * Follow the resident snapshot: print when it changes, print a heartbeat when it does not,
 * and stop on an abort signal. Everything the loop touches is injectable, so a test does not
 * have to wait for a clock.
 * @param options - file, read, print, now, sleep, intervalMs, heartbeatMs, signal, maxTicks.
 * @returns tick and printed counts.
 */
export async function watchResident(options = {}) {
    const file = options.file;
    const read = options.read ?? (() => readSnapshot(file));
    const print = options.print ?? ((line) => console.log(line));
    const now = options.now ?? Date.now;
    const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    const intervalMs = Number.isFinite(options.intervalMs) ? Math.max(200, options.intervalMs) : 2000;
    const heartbeatMs = Number.isFinite(options.heartbeatMs) ? options.heartbeatMs : 60000;
    const maxTicks = Number.isFinite(options.maxTicks) ? options.maxTicks : Infinity;
    const signal = options.signal;
    let previous;
    let printed = 0;
    let ticks = 0;
    let lastPrintAt = 0;
    let lastMissing;
    print('watching ' + String(file ?? '(no path)') + ' every ' + String(intervalMs) + ' ms; Ctrl+C to stop');
    while (!signal?.aborted && ticks < maxTicks) {
        ticks += 1;
        const at = now();
        const result = read();
        if (result?.missing !== undefined) {
            if (result.missing !== lastMissing) {
                print(clock(at) + '  ' + String(result.missing));
                printed += 1;
                lastMissing = result.missing;
                lastPrintAt = at;
            }
        }
        else {
            lastMissing = undefined;
            const snapshot = result?.value;
            const change = signature(snapshot);
            if (change !== signature(previous)) {
                print(lineFor(snapshot, previous, clock(at)));
                printed += 1;
                previous = snapshot;
                lastPrintAt = at;
            }
            else if (at - lastPrintAt >= heartbeatMs) {
                print(clock(at) + '  (no change in ' + String(Math.round((at - lastPrintAt) / 1000)) + 's)');
                printed += 1;
                lastPrintAt = at;
            }
        }
        if (ticks >= maxTicks || signal?.aborted)
            break;
        await sleep(intervalMs);
    }
    return { ticks, printed };
}

/** Wire the loop to the real snapshot file and to Ctrl+C. */
export async function followResident({ env = process.env, intervalMs, maxTicks, print } = {}) {
    const controller = new AbortController();
    const onInterrupt = () => controller.abort();
    process.once('SIGINT', onInterrupt);
    try {
        return await watchResident({ file: healthFile(env), intervalMs, maxTicks, print, signal: controller.signal });
    }
    finally {
        process.removeListener('SIGINT', onInterrupt);
    }
}
