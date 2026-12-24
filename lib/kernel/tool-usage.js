import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { dshHome } from '../paths.js';
/** Identical call, same args, inside this window is counted as a repeat. */
const REPEAT_WINDOW_MS = 10 * 60 * 1000;
/** The append-only usage ledger this plugin writes; one JSON line per tool call. */
export function usagePath(home = dshHome()) {
    return path.join(home, 'dsh-ops', 'usage.jsonl');
}
const recent = new Map();
const KEY_CAP = 512;
/** Hex digits kept from the argument digest: 128 bits, far more than a 512-entry window needs. */
const DIGEST_CHARS = 32;
/**
 * The repeat-cache key for one call.
 *
 * The arguments are hashed, never stored: a single `ops_write` can carry a multi-megabyte body,
 * and the window keeps up to `KEY_CAP` keys alive for ten minutes each, so keying on the raw text
 * made the ceiling of this cache the size of the largest calls rather than a constant (F6). The
 * digest preserves "same API, same arguments" exactly; two different arguments collide with
 * probability 2^-128, which the ledger can live with — it records a fact, not an authority.
 */
export const repeatKey = (session, api, argsText) => {
    const text = typeof argsText === 'string' ? argsText : String(argsText ?? '');
    const digest = createHash('sha256').update(text, 'utf8').digest('hex').slice(0, DIGEST_CHARS);
    return String(session) + '\u0000' + String(api) + '\u0000' + digest;
};
/**
 * Whether this call repeats an identical one inside the window.
 *
 * Repeat means "the same API arrived with the same arguments"; it says nothing
 * about whether the model needed the answer again, so the ledger records the
 * fact and the character count, never a saving.
 */
export function noteRepeat(session, api, argsText, now = Date.now()) {
    const key = repeatKey(session, api, argsText);
    // The digest was already computed to build the key; handing it back costs nothing and lets a
    // later reader tell "retried the same call after a failure" from "read the same thing twice".
    // Without it a repeat count says only that two calls matched, which is why the earlier reading
    // of this ledger treated every repeat as waste.
    const digest = key.slice(key.lastIndexOf('\u0000') + 1);
    const previous = recent.get(key);
    if (previous === undefined && recent.size >= KEY_CAP) {
        for (const [old, at] of recent)
            if (now - at > REPEAT_WINDOW_MS)
                recent.delete(old);
        if (recent.size >= KEY_CAP)
            recent.delete(recent.keys().next().value);
    }
    recent.set(key, now);
    return { repeat: previous !== undefined && now - previous <= REPEAT_WINDOW_MS, digest };
}
/**
 * The failure a tool result names, as far as the ledger should keep it.
 *
 * A failed call answers `{ status, error: { code, phase, ... } }` — `failure()` in
 * `lib/execution/files.js` has built that shape since the first version — but the usage line kept
 * only counts, so 15 failures in one day could not say which kind they were. The code is the one
 * field a reader needs to tell `NOT_FOUND` from `POLICY_DENIED` from a settling failure, and the
 * phase says whether the call died before or after touching anything.
 *
 * @param value - the tool result.
 * @returns the fields to spread into a usage line; empty when the result names no failure.
 */
/**
 * Whether this result offered the caller more.
 *
 * A page that reported `nextOffset` or a `continuation` spent a round trip on a partial answer;
 * the ledger has to carry that or the page ratio cannot be measured from history.
 * @param value - the result the tool returned.
 * @returns the fields to spread into a usage line.
 */
export function outcomePaged(value) {
    // A finished page also reports `nextOffset` — it is the position after the last row, not an
    // invitation to ask again. Counting it would report every complete read as partial.
    if (value?.complete === true)
        return { paged: false };
    return { paged: Number.isSafeInteger(value?.nextOffset) || typeof value?.continuation === 'string' };
}
export function outcomeFailure(value) {
    const error = value?.error;
    if (error === null || typeof error !== 'object') {
        // A failure that carries no error object is still a failure: the host rejects an unknown tool
        // before the plugin ever sees a receipt, so the shape has a status and nothing else. Recording
        // nothing made those calls indistinguishable from successes in every aggregate.
        const bare = value?.status === 'error' || value?.status === 'rejected';
        return bare ? { code: 'UNSTRUCTURED' } : {};
    }
    const code = typeof error.code === 'string' && error.code !== '' ? error.code : undefined;
    const phase = typeof error.phase === 'string' && error.phase !== '' ? error.phase : undefined;
    if (code === undefined && phase === undefined)
        return {};
    return { ...(code === undefined ? {} : { code }), ...(phase === undefined ? {} : { phase }) };
}
/**
 * The status a receipt actually carries, not just the worker's word.
 *
 * A worker often says `completed` for the page it produced while the outcome is
 * partial because the read was truncated; the ledger should not report that page
 * as a finished read.
 */
export function outcomeStatus(value) {
    const status = value?.status;
    // `partial_completion` is the worker's word for the same thing this ledger calls partial: the
    // projection maps it to a partial outcome with a continuation. Recording it verbatim put such a
    // call in the fail column, because the three flags only knew the word `partial`.
    if (status === 'partial_completion')
        return 'partial';
    if (status === 'completed' && (value.complete === false || value.pageComplete === false
        || value.truncated === true || value.scanComplete === false))
        return 'partial';
    return status;
}

/**
 * Directories this process already created. `mkdirSync` on an existing directory costs
 * about 0.3 ms on Windows and this runs on every tool call, so it is remembered; an
 * append that reports ENOENT (the directory was removed underneath us) forgets it.
 */
const preparedDirs = new Set();
function ensureDirectory(file) {
    const dir = path.dirname(file);
    if (preparedDirs.has(dir))
        return;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    preparedDirs.add(dir);
}
/** Stop growing the ledger past this size; the three ledgers share the ceiling. */
const USAGE_LOG_LIMIT = 2 * 1024 * 1024;
/**
 * One rotation per process.
 *
 * Set before the rename attempt, not after: a rename that fails on this platform must not be
 * retried on every append, which would turn a size problem into a per-call `stat`.
 */
let rotatedThisProcess = false;
/**
 * Move the ledger aside once it passes the ceiling.
 *
 * The other two ledgers replace nothing when they rotate, so their `.1` is only ever the first
 * overflow; here the previous `.1` is removed first, which keeps the disk use at two files no
 * matter how many days the plugin runs.
 * @param file - the ledger to check.
 */
function rotateIfNeeded(file) {
    if (rotatedThisProcess)
        return;
    try {
        if (!existsSync(file) || statSync(file).size <= USAGE_LOG_LIMIT)
            return;
        rotatedThisProcess = true;
        rmSync(file + '.1', { force: true });
        renameSync(file, file + '.1');
    }
    catch { /* the sink still works; the file only grows */ }
}
/** One ledger line, or nothing when the file cannot be written. */
export function recordUsage(entry, options = {}) {
    try {
        const file = usagePath(options.home);
        const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n';
        ensureDirectory(file);
        rotateIfNeeded(file);
        try {
            appendFileSync(file, line, 'utf8');
        }
        catch (error) {
            if (error?.code !== 'ENOENT')
                throw error;
            preparedDirs.delete(path.dirname(file));
            ensureDirectory(file);
            appendFileSync(file, line, 'utf8');
        }
    }
    catch { /* usage accounting never breaks a tool call */ }
}
/**
 * Parse the ledger; unreadable lines are skipped, never fatal.
 *
 * The rotated file is read first when it exists: `usage` is statistics, and halving the history to
 * keep a file small would trade the measurement away for a size nobody was bothered by. Rotation
 * bounds the disk, not the window.
 * @param file - the current ledger.
 * @returns the rows, oldest first.
 */
export function readUsage(file) {
    const rows = [];
    for (const source of [file + '.1', file]) {
        let text;
        try {
            text = readFileSync(source, 'utf8');
        }
        catch {
            continue;
        }
        for (const line of text.split('\n')) {
            if (!line.trim())
                continue;
            try {
                const row = JSON.parse(line);
                if (row && typeof row === 'object' && typeof row.api === 'string')
                    rows.push(row);
            }
            catch { /* a torn line is not a reason to lose the rest */ }
        }
    }
    return rows;
}
/**
 * Aggregate rows per API. These are counts and characters; this plugin has no
 * token meter, so no token or money figure is derived here.
 */
/**
 * What one call's status means for the ledger's three columns.
 *
 * Three states plus one exception: `completed` and `planned` (a finished dry run) are successes,
 * `partial` is a success with a next page, everything else is a failure. Both writers used to
 * spell this rule out themselves and both counted a dry run as failed.
 * @param {string} [status] - the result's own status.
 * @returns {{ ok: boolean, partial: boolean, failed: boolean }} the three flags.
 */
export function outcomeFlags(status) {
    const planned = status === 'planned';
    const partial = status === 'partial' || status === 'partial_completion';
    const completed = status === 'completed' || planned;
    return { ok: completed, partial, failed: !completed && !partial };
}

export function summarizeUsage(rows) {
    const byApi = new Map();
    for (const row of rows) {
        const entry = byApi.get(row.api) ?? { api: row.api, calls: 0, ok: 0, partial: 0, failed: 0, repeats: 0, outChars: 0, inChars: 0, ms: 0, statuses: {}, codes: {} };
        entry.calls += 1;
        // Three states, not two: `ok` means the call completed, `partial` means it completed with a next page,
        // and anything else is a failure. Rows written before `failed` existed keep their old meaning.
        const partial = row.partial === true || row.status === 'partial' || row.status === 'partial_completion';
        // `planned` is a finished dry run, not a failure: the PTC outcome and the TUI both treat it
        // as success. Reading it as "not completed, so failed" put dry runs in the fail column.
        const planned = row.status === 'planned';
        // A stored `failed` is a flag an older writer derived from its own vocabulary; when the status
        // says partial, the flag is the one that is wrong. Trusting the flag kept a
        // `partial_completion` row in the fail column while the row itself said partial.
        //
        // A row written before `ok` existed carries only its status, and this module has always
        // called `completed` a success: deriving failure from the *absence* of that flag put such
        // a row in the fail column while the row itself said it finished. An explicit `failed`
        // still wins, as it always did.
        const completedRow = planned || row.ok === true || row.status === 'completed';
        const failed = !partial && (row.failed === true || !completedRow);
        const status = typeof row.status === 'string' && row.status !== '' ? row.status : failed ? 'error' : partial ? 'partial' : 'completed';
        entry.statuses[status] = (entry.statuses[status] ?? 0) + 1;
        // A code is recorded whenever the result names one, including a partial that carries a next
        // step: that tells a reader what the failure was, not whether the call failed.
        const code = typeof row.code === 'string' && row.code !== '' ? row.code : undefined;
        if (code !== undefined)
            entry.codes[code] = (entry.codes[code] ?? 0) + 1;
        if (failed)
            entry.failed += 1;
        else if (partial)
            entry.partial += 1;
        else
            entry.ok += 1;
        if (row.repeat === true)
            entry.repeats += 1;
        entry.outChars += Number(row.outChars) || 0;
        entry.inChars += Number(row.inChars) || 0;
        entry.ms += Number(row.ms) || 0;
        byApi.set(row.api, entry);
    }
    const apis = [...byApi.values()].sort((a, b) => b.calls - a.calls || a.api.localeCompare(b.api));
    return { calls: rows.length, repeats: apis.reduce((sum, row) => sum + row.repeats, 0), apis };
}
