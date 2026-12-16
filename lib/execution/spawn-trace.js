/** Env- or marker-gated spawn timing.
 *
 * The resident-worker decision turns on one number nobody has measured in this host: how
 * much of a file call's wall clock is spent launching the worker versus everything else.
 * Recording is off unless the environment asks for it, or a marker file exists, so the
 * normal path pays one existsSync and never fails the call it measures.
 */
import { appendFileSync, existsSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { dshHome } from '../paths.js';

const stateDirectory = (env = process.env) => join(dshHome(env), 'dsh-ops');

/** Marker file that turns tracing on without restarting anything that reads env. */
export function traceMarker(env = process.env) {
    return env.DSH_OPS_SPAWN_TRACE_MARKER || join(stateDirectory(env), 'spawn-trace.on');
}

/** Where traces go: undefined means tracing is off. */
export function traceTarget(env = process.env) {
    const requested = Boolean(env.DSH_OPS_SPAWN_TRACE);
    if (!requested && !existsSync(traceMarker(env)))
        return undefined;
    return env.DSH_OPS_SPAWN_TRACE_FILE || join(stateDirectory(env), 'spawn-trace.jsonl');
}

/**
 * A trace file is evidence, not a log. A marker left armed for a week produced 519 lines and
 * 60 KB of measurements nobody re-read, so the file keeps one bounded generation beside it.
 */
export const MAX_TRACE_BYTES = 512 * 1024;

/**
 * Move the trace aside once it outgrows the cap.
 * @param target - trace file path.
 * @param maxBytes - size at which the current file becomes the older generation.
 * @returns whether a rotation happened.
 */
function rotateIfLarge(target, maxBytes = MAX_TRACE_BYTES) {
    try {
        if (statSync(target).size < maxBytes)
            return false;
        // Measured on Windows: fs.renameSync replaces an existing generation, so no pre-delete.
        renameSync(target, target + '.1');
        return true;
    }
    catch {
        return false;
    }
}

/** Append one timing record; a trace failure must never surface as a call failure. */
export function traceSpawn(record, env = process.env) {
    const target = traceTarget(env);
    if (!target)
        return;
    try {
        rotateIfLarge(target);
        appendFileSync(target, JSON.stringify({ at: new Date().toISOString(), ...record }) + '\n');
    }
    catch {
        // Measured, not enforced.
    }
}
