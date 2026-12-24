/** One record of what the publication layers decided, so a tool that is missing from an Agent's
 * surface can be read back instead of reconstructed after the fact.
 *
 * The session log cannot answer this: it records dispatches and results, never the moment the
 * host rebuilt an Agent's tool layer and dropped something. A withdrawn `ops_bash`, a refused
 * admission, an unused native provider or a declined panel all look the same after a restart:
 * nothing at all. This sink carries the missing half for every layer that registers, restricts,
 * or withdraws a tool, and for the paths that fail while doing it.
 *
 * Redaction is structural: only the keys below are written. `layer` and `site` are short codes,
 * never paths; `reason` is an enumerated failure class, never a message; `session` is the
 * session's own id, never a prompt, tool argument or work path.
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { dshHome } from '../paths.js';
export const PUBLICATION_LOG_ENV = 'DSH_OPS_PUBLICATION_LOG';
/** The pre-rename switch stayed honoured so an existing profile keeps working. */
export const LEGACY_PUBLICATION_LOG_ENV = 'DSH_OPS_SHELL_LOG';
/** Stop growing the sink past this size; one rotation per process, then stay quiet. */
const PUBLICATION_LOG_LIMIT = 2 * 1024 * 1024;
/** A clipped message is the only free text a record carries: `action: other` is undiagnosable without it. */
const NOTE_LIMIT = 120;
/** A publication names the API it is about: five call sites pass one, and without it a load line cannot be attributed. */
const API_LIMIT = 64;
const RECORD_KEYS = Object.freeze(['at', 'pid', 'kind', 'layer', 'site', 'api', 'session', 'generation', 'published', 'probe', 'action', 'reason', 'tools', 'durationMs', 'note']);
const KINDS = Object.freeze(['skip', 'publish', 'withdraw', 'probe-miss', 'error', 'timing']);
/** Which subsystem owns the decision. Without it, one file would mix five unrelated stories. */
export const LAYERS = Object.freeze(['shell', 'ptc', 'native', 'replace', 'deny', 'discovery', 'execution', 'kernel', 'ui', 'config', 'prompt']);
/** Enumerated failure classes. A free-text message would make two records uncomparable. */
export const REASONS = Object.freeze(['no-match', 'dispatch-mismatch', 'grant-absent', 'predicate-failed', 'admission-denied', 'probe-miss', 'worker-absent', 'attach-failed', 'detach-failed', 'cleanup-failed', 'deferred-failed', 'lifecycle-failed', 'cancelled', 'job-admission', 'declined', 'duplicate', 'save-failed', 'delivery-failed', 'config-invalid', 'other']);
/** An empty or whitespace-only `DSH_HOME` falls back to the OS home and is always resolved:
 *  `path.join('', 'dsh-ops', ...)` would otherwise drop the sink into whatever directory the
 *  process happens to be started in, and `??` alone does not catch `''`. */
const home = (env) => dshHome(env);
const configured = (env) => {
    for (const name of [PUBLICATION_LOG_ENV, LEGACY_PUBLICATION_LOG_ENV]) {
        const raw = typeof env[name] === 'string' ? env[name].trim() : undefined;
        if (raw !== undefined && raw !== '')
            return raw;
    }
    return undefined;
};
/**
 * The sink is on by default: a registration can vanish without a log line anywhere else, and an
 * operator who restarts the app should be able to read back whether this plugin saw it.
 * `0`/`false` turns it off; a path redirects it.
 */
export function publicationTarget(env = {}) {
    const raw = configured(env);
    if (raw === '0' || raw === 'false')
        return undefined;
    if (raw !== undefined && raw !== '1' && raw !== 'true')
        return path.resolve(raw);
    return path.join(home(env), 'dsh-ops', 'publication', 'publication.jsonl');
}
/** The Agent's own session id, or undefined when the Agent cannot be read that far. */
export function sessionIdOf(agent) {
    try {
        const id = agent?.session?.id;
        return typeof id === 'string' ? id : undefined;
    }
    catch {
        return undefined;
    }
}
const clipped = (value, limit) => typeof value === 'string' && value.length > limit ? value.slice(0, limit) : value;
const closedShape = (fields) => {
    if (!fields || typeof fields !== 'object')
        return 'no-fields';
    if (!KINDS.includes(fields.kind))
        return 'kind';
    if (!LAYERS.includes(fields.layer))
        return 'layer';
    if (fields.reason !== undefined && !REASONS.includes(fields.reason))
        return 'reason';
    // A duration is a number of milliseconds; a string or a negative would make rows incomparable.
    if (fields.durationMs !== undefined && !(Number.isFinite(fields.durationMs) && fields.durationMs >= 0))
        return 'durationMs';
    // Free text only arrives as a clipped note; a record that accepts a string here could carry a file body.
    if (fields.note !== undefined && typeof fields.note !== 'string')
        return 'note';
    if (fields.kind === 'timing' && fields.durationMs === undefined)
        return 'timing-without-duration';
    return undefined;
};
/**
 * How many consecutive write failures close the sink.
 *
 * One failure used to close it for the rest of the process, so a single transient refusal — a
 * scanner holding the file during rotation, a momentary permission change, a full disk that is
 * then cleared — silenced the ledger for good (F273). Failures are counted instead: a sink that
 * cannot write three times in a row is broken, and one that recovers keeps its line.
 */
export const MAX_WRITE_FAILURES = 3;
/**
 * Open the sink. Every failure path returns an object that declines to write: a tool must never
 * be refused publication because its own log could not be appended.
 */
export function createPublicationLog(options = {}) {
    const env = options.env ?? process.env;
    const target = options.target ?? publicationTarget(env);
    if (target === undefined)
        return { path: undefined, record: () => false };
    const limit = options.limit ?? PUBLICATION_LOG_LIMIT;
    const write = options.write ?? ((line) => {
        mkdirSync(path.dirname(target), { recursive: true });
        appendFileSync(target, line);
    });
    const state = { closed: false, rotated: false, failures: 0 };
    const limitFailures = options.maxFailures ?? MAX_WRITE_FAILURES;
    return {
        path: target,
        record(fields) {
            if (state.closed || closedShape(fields) !== undefined)
                return false;
            const entry = { at: new Date().toISOString(), pid: process.pid };
            for (const key of RECORD_KEYS) {
                const value = fields[key];
                if (value === undefined)
                    continue;
                entry[key] = key === 'session' ? clipped(String(value), 64) : key === 'api' ? clipped(String(value), API_LIMIT) : key === 'note' ? clipped(String(value), NOTE_LIMIT) : value;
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
                    // Rotation is a nicety: if the rename is refused, keep appending to the current
                    // file rather than losing the line or retrying the rename on every record.
                    state.rotated = true;
                    try {
                        renameSync(target, target + '.1');
                    }
                    catch { /* the sink still works; the file only grows */ }
                }
                write(line);
                state.failures = 0;
                return true;
            }
            catch {
                state.failures += 1;
                if (state.failures >= limitFailures)
                    state.closed = true;
                return false;
            }
        },
    };
}
const sink = createPublicationLog();
/** The process-wide sink. Records are best-effort; a failure never reaches the caller. */
export const publicationRecord = (fields) => {
    try {
        return sink.record(fields);
    }
    catch {
        return false;
    }
};
