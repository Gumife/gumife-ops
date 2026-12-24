/**
 * `dsh-ops resident [status]`: whether the resident worker path is in use, per channel.
 *
 * The plugin records one snapshot per host process, so this command reads the file the
 * running host last wrote. It exists because the three failures that hit this path were
 * all silent: the tool answers looked identical while the fast path was off.
 *
 * @module dsh-ops/cli/resident
 */
import { readFileSync } from 'node:fs';
import { errorMessage } from '../shells/types.js';
import { healthFile } from '../execution/resident-health.js';
import { followResident } from './resident-watch.js';
import { channelPathKind, counted, kindOf } from './shape.js';

/**
 * Render one snapshot for a terminal.
 * @param snapshot - the recorded health object.
 * @param file - where it was read from.
 * @returns the report text.
 */
/**
 * Whether a pid is a live process right now.
 *
 * EPERM means the process exists but belongs to someone else, which still counts as alive; ESRCH
 * is the only answer that proves the snapshot outlived its host.
 * @param pid - the recorded pid.
 * @returns whether it is running.
 */
export function processAlive(pid) {
    if (!Number.isSafeInteger(pid) || pid <= 0)
        return false;
    try {
        process.kill(pid, 0);
        return true;
    }
    catch (error) {
        return error?.code === 'EPERM';
    }
}
export function renderHealth(snapshot, file, options = {}) {
    let header = '  snapshot   ' + file + ' (written ' + String(snapshot?.at ?? 'unknown') + ', pid ' + String(snapshot?.pid ?? '?') + ')';
    // The snapshot is written lazily, on the first bash or file call of a host process, so after a
    // restart this file still describes the host that exited: its counters look current and are
    // not. Say so instead of letting the reader believe them.
    if (options.stale === true)
        header += ', stale: pid ' + String(snapshot?.pid ?? '?') + ' is not running; the next bash or file call refreshes it';
    const lines = ['resident worker health', header];
    const channels = snapshot?.channels;
    // The snapshot is JSON on disk, so a string here is one keystroke away. `Object.keys` on a
    // string yields its character indexes, which this rendered as four channels named 0..3 that
    // nobody had asked for, with `frames 0` standing in for a measurement that never happened.
    const mapped = channels !== null && typeof channels === 'object' && !Array.isArray(channels);
    const names = mapped ? Object.keys(channels) : [];
    if (channels !== undefined && !mapped)
        lines.push('  channels   the snapshot keeps no channel map (' + kindOf(channels) + '), so nothing is claimed below');
    else if (names.length === 0)
        lines.push('  channels   none recorded yet');
    for (const name of names) {
        const state = channels[name];
        if (state === null || typeof state !== 'object') {
            lines.push('  ' + name.padEnd(10) + 'unreadable'.padEnd(16) + 'the entry is not a channel record (' + kindOf(state) + ')');
            continue;
        }
        // Three fast-path states, not two: `parent` is the shell kept alive between calls, and it
        // shares this channel with the resident worker. Rendering it as `unused` told the operator
        // that a channel serving frames had never been asked for.
        const kind = channelPathKind(state?.path);
        const path = kind === 'resident' ? 'resident'
            : kind === 'parent' ? 'parent shell'
                : kind === 'one-shot' ? 'ONE-SHOT (slow)' : 'unused';
        let line = '  ' + name.padEnd(10) + path.padEnd(16) + ' frames ' + counted(state.frames) + ', fallbacks ' + counted(state.fallbacks);
        if (Number.isFinite(state?.instances))
            line += ', instances ' + String(state.instances) + ' (peak ' + String(state.peak ?? 0) + '), busy ' + String(state.busy ?? 0);
        if (state?.lastReason !== undefined)
            line += ', last ' + String(state.lastReason) + ' at ' + String(state.lastAt);
        lines.push(line);
        if (Number.isFinite(state?.spawns)) {
            lines.push('  ' + ''.padEnd(10) + ''.padEnd(16) + 'spawns ' + String(state.spawns) + ', deaths ' + String(state.deaths ?? 0)
                + ', timeouts ' + String(state.timeouts ?? 0) + ', aborts ' + String(state.aborts ?? 0)
                + ', restarts ' + String(state.restarts ?? 0));
        }
    }
    return lines.join('\n');
}

/**
 * Run `resident status` or follow it with `resident watch`.
 * @param options - argv values.
 * @returns the exit code: 0 with a report, 2 for an unknown subcommand, 1 when the snapshot is off.
 */
export function commandResident(options = {}) {
    const action = options.action ?? 'status';
    if (action === 'watch') {
        const intervalMs = Number(options.intervalMs);
        return followResident({ intervalMs: Number.isFinite(intervalMs) ? intervalMs : undefined }).then(() => 0);
    }
    if (action !== 'status') {
        console.error('dsh-ops resident: expected status or watch; usage: dsh-ops resident [status|watch] [--json] [--interval <ms>]');
        return 2;
    }
    const file = healthFile();
    if (file === undefined) {
        console.error('dsh-ops resident: the health snapshot is switched off (DSH_OPS_RESIDENT_HEALTH=off)');
        return 1;
    }
    let snapshot;
    try {
        snapshot = JSON.parse(readFileSync(file, 'utf8'));
    }
    catch (error) {
        if (error?.code === 'ENOENT') {
            console.log('resident worker health');
            console.log('  snapshot   ' + file);
            console.log('  no snapshot yet: the plugin has not served a call in this host process');
            return 0;
        }
        console.error('dsh-ops resident: the snapshot could not be read: ' + errorMessage(error));
        return 1;
    }
    const stale = Number.isSafeInteger(snapshot?.pid) ? !processAlive(snapshot.pid) : undefined;
    if (options.json === true) {
        process.stdout.write(JSON.stringify({ ...snapshot, ...(stale === undefined ? {} : { stale }) }, null, 2) + '\n');
    }
    else {
        console.log(renderHealth(snapshot, file, { stale }));
    }
    return 0;
}
