/** A record of what the batching-guidance latch decided, so real use can be read back
 * instead of trusted. The latch has three outcomes — teach, latch, re-teach after a
 * compression fold — and only two of them are visible in the conversation. The third
 * ("the lesson is already there, stay quiet") and the fold evidence behind it are
 * invisible by nature, which is exactly why they get a sink.
 *
 * The record answers: for this session, when was the lesson first handed over, when did
 * the surface record satisfy the latch instead, and when did a fold make a re-teach
 * necessary? It is the audit trail for the token cost the latch exists to save.
 *
 * Redaction is structural: only the keys below are written. Lesson text, prompts, tool
 * arguments and work paths never enter it, so the file is safe to hand over intact.
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const LATCH_LOG_ENV = 'DSH_OPS_LATCH_LOG';
/** Stop growing the sink past this size; one rotation per process, then stay quiet. */
export const LATCH_LOG_LIMIT = 2 * 1024 * 1024;
const RECORD_KEYS = Object.freeze(['at', 'pid', 'kind', 'session', 'seq', 'folded', 'ranges', 'queryMs', 'reason']);
const KINDS = Object.freeze(['teach', 'latch', 'reteach', 'fold', 'skip']);
const home = (env) => env.DSH_HOME ?? path.join(os.homedir(), '.dsh');
/**
 * The sink is on by default: an operator who restarts the app should be able to read back
 * what the latch did. `0`/`false` turns it off; a path redirects it.
 */
export function latchTarget(env = {}) {
    const raw = typeof env[LATCH_LOG_ENV] === 'string' ? env[LATCH_LOG_ENV].trim() : undefined;
    if (raw === '0' || raw === 'false')
        return undefined;
    if (raw !== undefined && raw !== '' && raw !== '1' && raw !== 'true')
        return path.resolve(raw);
    return path.join(home(env), 'dsh-ops', 'latch', 'latch.jsonl');
}
const clipped = (value, limit) => typeof value === 'string' && value.length > limit ? value.slice(0, limit) : value;
/**
 * Open the sink. Every failure path returns an object that declines to write: a latch must
 * never refuse a model step because its own log could not be appended.
 */
export function createLatchLog(options = {}) {
    const env = options.env ?? process.env;
    const target = options.target ?? latchTarget(env);
    if (target === undefined)
        return { path: undefined, record: () => false };
    const limit = options.limit ?? LATCH_LOG_LIMIT;
    const write = options.write ?? ((line) => {
        mkdirSync(path.dirname(target), { recursive: true });
        appendFileSync(target, line);
    });
    const state = { closed: false, rotated: false };
    return {
        path: target,
        record(fields) {
            if (state.closed || !KINDS.includes(fields?.kind))
                return false;
            const entry = { at: new Date().toISOString(), pid: process.pid };
            for (const key of RECORD_KEYS) {
                const value = fields[key];
                if (value === undefined)
                    continue;
                entry[key] = key === 'reason' ? clipped(String(value), 120)
                    : key === 'ranges' && Array.isArray(value) ? value.slice(0, 32)
                        : value;
            }
            let line;
            try {
                line = JSON.stringify(entry) + String.fromCharCode(10);
            }
            catch {
                return false;
            }
            try {
                if (!state.rotated && existsSync(target) && statSync(target).size > limit) {
                    state.rotated = true;
                    renameSync(target, target + '.1');
                }
                write(line);
                return true;
            }
            catch {
                state.closed = true;
                return false;
            }
        },
    };
}
const sink = createLatchLog();
/** The process-wide sink. Records are best-effort; a failure never reaches the caller. */
export const latchRecord = (fields) => {
    try {
        return sink.record(fields);
    }
    catch {
        return false;
    }
};
export const latchLogPath = sink.path;