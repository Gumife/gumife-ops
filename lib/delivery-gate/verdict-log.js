/** One record of what the delivery gate decided about one turn-stopping observation.
 *
 * The gate narrates itself through `report(ctx, ...)` (components/delivery-gate/index.js), which
 * goes to `ctx.logger.debug`, and the host persists no logger output — so after a restart nothing
 * proves whether the acceptance script ran, what it decided, or why it stayed silent. This sink
 * carries that half. Redaction is structural: only RECORD_KEYS are written, `digest` is a hash,
 * `scope` and `reason` are short enumerations, and `session` is the session's own id, never a
 * prompt, tool argument or work path.
 *
 * Absence of a *decision* is meaningful too: a workspace with no acceptance script, or a session
 * with no workspace, reaches `skipped` (reasons `no-script` / `no-workspace`), written once per
 * session. `unavailable` is reserved for a gate that could not run at all, so a reader can tell
 * "not applicable" from "the gate broke" by the verdict alone.
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const GATE_LOG_ENV = 'DSH_OPS_GATE_LOG';
/** Stop growing the sink past this size; one rotation per process, then stay quiet. */
export const GATE_LOG_LIMIT = 2 * 1024 * 1024;
const RECORD_KEYS = Object.freeze(['session', 'turn', 'verdict', 'code', 'digest', 'scope', 'head', 'tree', 'durationMs', 'steered', 'rounds', 'reason']);
/** The exact set of outcomes the gate can reach. A free-text verdict would make rows incomparable. */
export const VERDICTS = Object.freeze(['pass', 'fail', 'broken', 'skipped', 'unchanged', 'throttled', 'cancelled', 'disabled', 'unavailable']);
/** Enumerated classes; `other` exists so an unknown exit code still lands somewhere comparable. */
export const REASONS = Object.freeze(['shell-unusable', 'prompt-section', 'steer-failed', 'budget-spent', 'interpreter-missing', 'timeout', 'no-script', 'no-workspace', 'other']);
const home = (env) => env.DSH_HOME ?? path.join(os.homedir(), '.dsh');
/**
 * Where the sink goes. Unset (or a bare "1") means the default file; "0"/"false" turns it off;
 * anything else is a path, so a test or another profile can redirect it.
 *
 * @param {Record<string, string | undefined>} env - environment to read.
 * @returns {string | undefined} the target file, or undefined when the sink is off.
 */
export function gateLogTarget(env = {}) {
    const raw = typeof env[GATE_LOG_ENV] === 'string' ? env[GATE_LOG_ENV].trim() : undefined;
    if (raw === '0' || raw === 'false')
        return undefined;
    if (raw !== undefined && raw !== '' && raw !== '1' && raw !== 'true')
        return path.resolve(raw);
    return path.join(home(env), 'dsh-ops', 'gate', 'verdicts.jsonl');
}
const clipped = (value, limit) => typeof value === 'string' && value.length > limit ? value.slice(0, limit) : value;
const isInteger = (value) => typeof value === 'number' && Number.isSafeInteger(value);
/** Which field made a record unshaped, or undefined when the record may be written. */
function closedShape(fields) {
    if (!fields || typeof fields !== 'object')
        return 'no-fields';
    if (!VERDICTS.includes(fields.verdict))
        return 'verdict';
    if (fields.reason !== undefined && !REASONS.includes(fields.reason))
        return 'reason';
    if (fields.durationMs !== undefined && !(Number.isFinite(fields.durationMs) && fields.durationMs >= 0))
        return 'durationMs';
    if (fields.turn !== undefined && !isInteger(fields.turn))
        return 'turn';
    if (fields.rounds !== undefined && !isInteger(fields.rounds))
        return 'rounds';
    if (fields.code !== undefined && !isInteger(fields.code))
        return 'code';
    if (fields.steered !== undefined && typeof fields.steered !== 'boolean')
        return 'steered';
    return undefined;
}
/** Consecutive write failures that close the sink; a recovered sink keeps its line. */
export const MAX_WRITE_FAILURES = 3;
/**
 * Open the sink. Every failure path returns an object that declines to write: a gate verdict
 * must never break the turn because its own log could not be appended.
 *
 * @param {{ env?: Record<string, string | undefined>, target?: string, limit?: number, write?: (line: string) => void, maxFailures?: number }} options - overrides for tests.
 * @returns {{ path: string | undefined, record: (fields: Record<string, unknown>) => boolean }} the sink.
 */
export function createGateLog(options = {}) {
    const env = options.env ?? process.env;
    const target = options.target ?? gateLogTarget(env);
    if (target === undefined)
        return { path: undefined, record: () => false };
    const limit = options.limit ?? GATE_LOG_LIMIT;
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
                entry[key] = key === 'session' || key === 'digest' || key === 'scope' || key === 'head' || key === 'tree' ? clipped(String(value), 64) : value;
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
                    // Rotation is a nicety: if the rename is refused, keep appending to the
                    // current file rather than losing the line or retrying every record.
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
// `node --test` marks every child with NODE_TEST_CONTEXT. A suite that drives the gate
// without injecting its own recorder would otherwise append fake verdicts to the real
// file the user reads back; an explicit target (createGateLog) or an explicit
// DSH_OPS_GATE_LOG still works, because those callers asked for that file.
/**
 * Whether this process is a test run: node --test marks its children, and a suite run
 * by hand is the file named *.test.mjs. Either way the default sink must stay inert, or
 * a case that drives the gate writes fake verdicts into the file the user reads back.
 *
 * @param env - environment to read (injectable for the suite).
 * @param argv1 - entry script path (injectable for the suite).
 */
export function inTestProcess(env = process.env, argv1 = process.argv[1]) {
    const marked = typeof env.NODE_TEST_CONTEXT === 'string' && env.NODE_TEST_CONTEXT !== '';
    const named = typeof argv1 === 'string' && /\.test\.(mjs|cjs|js|ts)$/.test(argv1);
    return marked || named;
}
const sinkExplicit = (process.env[GATE_LOG_ENV] ?? '') !== '';
export const gateLogSuppressed = inTestProcess() && !sinkExplicit;
const sink = gateLogSuppressed ? { path: undefined, record: () => false } : createGateLog();
/** The process-wide sink. Records are best-effort; a failure never reaches the caller. */
export const gateVerdict = (fields) => {
    try {
        return sink.record(fields);
    }
    catch {
        return false;
    }
};
export const gateLogPath = sink.path;
