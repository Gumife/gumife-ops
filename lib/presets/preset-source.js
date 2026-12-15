/** Which source answered a preset question, on disk.
 *
 * `presetOf` reports the source it used at debug level, and this host keeps no readable log of
 * `ctx.logger` output: 576 gate verdicts were recorded while zero of the gate's own log lines
 * reached `desktop.log` or `host.log`. A fact that decides which OPS mode mounts therefore had no
 * way to be read back. This writes it where the plugin already keeps its small state files
 * (`host-smoke.json`, `resident-health.json`), so `doctor` and a plain `cat` can answer it.
 *
 * Best effort by design: a write that fails returns false and changes nothing about the identity
 * it records.
 *
 * @module dsh-ops/presets/preset-source
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { dshHome } from '../paths.js';
/** How many sessions the record keeps; the newest wins. */
const KEEP = 16;
/**
 * Where the record lives.
 * @param env - the environment that names the home.
 * @returns the absolute path of the record.
 */
export function presetSourceFile(env = process.env) {
    return join(dshHome(env), 'dsh-ops', 'preset-source.json');
}
/**
 * Read the record back.
 * @param env - the environment that names the home.
 * @returns `{ at, sessions }`, or undefined when there is nothing readable.
 */
export function readPresetSource(env = process.env) {
    try {
        const parsed = JSON.parse(readFileSync(presetSourceFile(env), 'utf8'));
        if (parsed === null || typeof parsed !== 'object')
            return undefined;
        const sessions = parsed.sessions !== null && typeof parsed.sessions === 'object' ? parsed.sessions : {};
        return { at: typeof parsed.at === 'number' ? parsed.at : undefined, sessions };
    }
    catch {
        return undefined;
    }
}
/**
 * Record that `source` answered for `sessionId`.
 *
 * A session without an id is not recorded: the caller's answer still stands, it just has nowhere
 * to go. The same source is not rewritten, so a hot predicate costs one read and no write.
 * @param env - the environment that names the home.
 * @param sessionId - the session the answer belongs to.
 * @param source - the source name `resolvePreset` returned.
 * @param at - the timestamp to record.
 * @returns true when the file was written.
 */
export function recordPresetSource(env, sessionId, source, at = Date.now()) {
    if (typeof sessionId !== 'string' || sessionId === '')
        return false;
    const current = readPresetSource(env);
    if (current?.sessions?.[sessionId]?.source === source)
        return false;
    const sessions = { ...(current?.sessions ?? {}), [sessionId]: { source, at } };
    const kept = Object.entries(sessions)
        .sort((left, right) => (right[1]?.at ?? 0) - (left[1]?.at ?? 0))
        .slice(0, KEEP);
    const file = presetSourceFile(env);
    try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify({ at, sessions: Object.fromEntries(kept) }, null, 2) + '\n');
        return true;
    }
    catch {
        return false;
    }
}
