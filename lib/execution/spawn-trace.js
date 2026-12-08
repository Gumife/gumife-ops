/** Env- or marker-gated spawn timing.
 *
 * The resident-worker decision turns on one number nobody has measured in this host: how
 * much of a file call's wall clock is spent launching the worker versus everything else.
 * Recording is off unless the environment asks for it, or a marker file exists, so the
 * normal path pays one existsSync and never fails the call it measures.
 */
import { appendFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const stateDirectory = () => join(homedir(), '.dsh', 'dsh-ops');

/** Marker file that turns tracing on without restarting anything that reads env. */
export function traceMarker(env = process.env) {
    return env.DSH_OPS_SPAWN_TRACE_MARKER || join(stateDirectory(), 'spawn-trace.on');
}

/** Where traces go: undefined means tracing is off. */
export function traceTarget(env = process.env) {
    const requested = Boolean(env.DSH_OPS_SPAWN_TRACE);
    if (!requested && !existsSync(traceMarker(env)))
        return undefined;
    return env.DSH_OPS_SPAWN_TRACE_FILE || join(stateDirectory(), 'spawn-trace.jsonl');
}

/** Append one timing record; a trace failure must never surface as a call failure. */
export function traceSpawn(record, env = process.env) {
    const target = traceTarget(env);
    if (!target)
        return;
    try {
        appendFileSync(target, JSON.stringify({ at: new Date().toISOString(), ...record }) + '\n');
    }
    catch {
        // Measured, not enforced.
    }
}
