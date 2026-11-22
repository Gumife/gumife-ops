/** Dev-only record of per-step replacement admission. Off unless `DSH_OPS_ADMISSION_LEDGER` names a sink.
 *
 * The record answers one question only: was an official tool kept in the captured step's
 * surface while the OPS counterpart that was supposed to replace it could not be admitted?
 * That is the divergence #794 asks about, and it cannot be answered from the tool catalogue —
 * it has to come from the decision the plugin actually made for that activation.
 *
 * Redaction is structural: the record shape below is closed, and nothing else is written.
 * Arguments, messages, prompts, work paths and tool output never enter it. Callers cannot
 * widen it by passing extra fields.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const ADMISSION_LEDGER_ENV = 'DSH_OPS_ADMISSION_LEDGER';
/**
 * Cost of the captured step's surface, as the plugin can see it: one definition per tool,
 * measured in serialised bytes. It is not the wire payload — the host owns that — but it is
 * the same list the decision was made over, so two arms can be compared without a request dump.
 */
export function surfaceCost(definitions) {
    if (!Array.isArray(definitions))
        return undefined;
    let bytes = 0, unmeasured = 0;
    for (const definition of definitions) {
        try {
            bytes += Buffer.byteLength(JSON.stringify(definition));
        }
        catch {
            unmeasured += 1;
        }
    }
    return { tools: definitions.length, bytes, unmeasured };
}
/** Stop writing rather than grow an experiment file without bound. */
export const ADMISSION_LEDGER_LIMIT = 8 * 1024 * 1024;
const RECORD_KEYS = Object.freeze(['at', 'kind', 'mode', 'official', 'counterpart', 'advertised', 'admitted', 'reason', 'scope', 'tools', 'bytes', 'unmeasured']);
const DIGEST = /^[a-f0-9]{64}$/u;
const short = (value) => createHash('sha256').update(String(value)).digest('hex').slice(0, 12);
const home = (env) => env.DSH_HOME ?? path.join(os.homedir(), '.dsh');
/**
 * Build the only record shape this ledger can write; unknown fields are dropped.
 * `scope` is reduced to a short digest so a session id never lands in the file.
 */
export function admissionEntry(fields) {
    const entry = {
        at: new Date(fields.now ?? Date.now()).toISOString(),
        kind: fields.kind,
        mode: fields.mode,
        official: fields.official,
        counterpart: fields.counterpart,
        advertised: typeof fields.advertised === 'boolean' ? fields.advertised : undefined,
        admitted: typeof fields.admitted === 'boolean' ? fields.admitted : undefined,
        reason: fields.reason,
        scope: fields.scope === undefined ? undefined : short(fields.scope),
        tools: Number.isSafeInteger(fields.tools) ? fields.tools : undefined,
        bytes: Number.isSafeInteger(fields.bytes) ? fields.bytes : undefined,
        unmeasured: Number.isSafeInteger(fields.unmeasured) ? fields.unmeasured : undefined,
    };
    for (const key of RECORD_KEYS)
        if (entry[key] === undefined)
            delete entry[key];
    return entry;
}
/**
 * Resolve the sink from the environment, or from an operator marker file when the desktop app
 * was started without one; `1`/`true` pick the default experiment file.
 */
export function admissionTarget(env = process.env, options = {}) {
    const exists = options.exists ?? existsSync;
    const value = env[ADMISSION_LEDGER_ENV];
    if (value === undefined)
        return exists(path.join(home(env), 'dsh-ops', 'admission', 'ENABLED'))
            ? path.join(home(env), 'dsh-ops', 'admission', `admission-${process.pid}.jsonl`)
            : undefined;
    const trimmed = value.trim();
    if (trimmed === '' || trimmed === '0' || trimmed === 'false')
        return undefined;
    if (trimmed === '1' || trimmed === 'true')
        return path.join(home(env), 'dsh-ops', 'admission', `admission-${process.pid}.jsonl`);
    return path.isAbsolute(trimmed) ? trimmed : path.resolve(trimmed);
}
/**
 * Open the ledger. Every failure path returns an object that silently declines to write:
 * an experiment must never refuse a model step because its own log could not be appended.
 */
export function openAdmissionLedger(options = {}) {
    const target = options.target ?? admissionTarget(options.env ?? process.env);
    if (target === undefined)
        return undefined;
    const limit = options.limit ?? ADMISSION_LEDGER_LIMIT;
    const write = options.write ?? ((line) => {
        mkdirSync(path.dirname(target), { recursive: true });
        appendFileSync(target, line);
    });
    const counters = { written: 0, failed: 0, full: false };
    return {
        path: target,
        counters,
        record(fields) {
            if (counters.full)
                return false;
            let line;
            try {
                line = JSON.stringify(admissionEntry(fields)) + '\n';
            }
            catch {
                counters.failed += 1;
                return false;
            }
            if (Buffer.byteLength(line) + counters.written > limit) {
                counters.full = true;
                return false;
            }
            try {
                write(line);
                counters.written += Buffer.byteLength(line);
                return true;
            }
            catch {
                counters.failed += 1;
                return false;
            }
        },
    };
}
const ledgers = new WeakMap();
/** One ledger per component context; `undefined` unless the environment asks for one. */
export function ledgerFor(ctx, mode) {
    if (ctx === undefined || ctx === null || typeof ctx !== 'object')
        return undefined;
    const known = ledgers.get(ctx);
    if (known !== undefined)
        return known ?? undefined;
    const opened = openAdmissionLedger();
    const ledger = opened === undefined ? undefined : { ...opened, mode };
    ledgers.set(ctx, ledger ?? null);
    return ledger;
}
