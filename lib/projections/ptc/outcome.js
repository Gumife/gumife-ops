/** The PTC projection preserves canonical facts and never replays an operation. */
import { errorPolicy } from '../../kernel/errors.js';
import { continuationFor } from './continuation.js';
import { CHANGE_FIRST, continueReading, nextStepFor } from './next-step.js';
import { notePtcDelivery } from '../delivery-stats.js';
export function record(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
}
export const count = (value) => Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0;
const effects = new Set(['none', 'applied', 'partial', 'unknown']);
function effect(value, fallback) {
    return typeof value.effectState === 'string' && effects.has(value.effectState)
        ? value.effectState : fallback;
}
/** Retry guidance per failure code, used only when the worker sent none of its own. */
const FALLBACK_GUIDANCE = {
    INVALID_ARGUMENT: 'Correct the request; the message names the offending field or value.',
    NOT_FOUND: 'Confirm the path from a prior listing (ops_glob) instead of guessing it.',
    IS_DIRECTORY: 'Address a file path, not a directory.',
    REVISION_CONFLICT: 'Inspect the current revision before preparing a new request; do not blindly retry.',
    SEARCH_STALE: 'Discard the continuation and start a fresh bounded query; the cursor grants no authority.',
    REFERENCE_EXPIRED: 'Acquire a fresh observation; references never grant authority.',
    RESULT_PARTIAL: 'Narrow the request or start a fresh bounded query; an incomplete observation grants no continuation.',
    TIMEOUT: 'Narrow the request — a smaller path, a tighter glob, or a smaller page — and retry; nothing was changed.',
    UNSUPPORTED_DOCUMENT: 'Check the bytes, not the extension: use ops_read_pdf for PDFs, ops_read_docx for DOCX, and ops_read_table only for CSV/TSV.',
    DOCUMENT_PARSE_ERROR: 'The bytes did not parse as the requested document format; confirm the file is the type it claims and is not truncated before retrying.',
    ACCESS_DENIED: 'The operating system refused this path for the executor process itself — either the path ACL or the confinement its launcher applies. Changing the DSH permission selector does not lift that: verify the path is writable for the executor process, or choose one under the workspace.',
};
const UNKNOWN_EFFECT_GUIDANCE = 'Verify the current state with a read before any recovery; do not repeat a possible write.';
/** One generic worker sentence is worth keeping, but the concrete next step depends on what failed. */
const INVALID_ARGUMENT_DETAILS = [
    [/regex parse error|unclosed group|unclosed character class|repetition operator/i, 'The pattern itself failed to parse: fix the regular expression and send it again.'],
    [/unknown field/i, 'The request carried a field this tool does not accept: remove or rename it, as the message lists the accepted fields.'],
    [/is a directory/i, 'The path is a directory: pass a file path, or enumerate its entries with ops_glob and kind:"directory".'],
    [/absolute path/i, 'Pass an absolute path.'],
];
/** Every failure carries a next step: the worker's own advice first, then a code or effect based default. */
function guidance(facts, nextAction, fallback) {
    const base = typeof nextAction === 'string' && nextAction.length > 0 ? nextAction
        : fallback ?? FALLBACK_GUIDANCE[facts.code]
            ?? (facts.state === 'unknown' ? UNKNOWN_EFFECT_GUIDANCE
                : 'Inspect the failure facts under data; correct the request before re-sending it.');
    const parts = [base];
    if (facts.code === 'INVALID_ARGUMENT' && /^Correct the request/i.test(base)) {
        for (const [pattern, advice] of INVALID_ARGUMENT_DETAILS) {
            if (pattern.test(facts.message)) {
                parts.push(advice);
                break;
            }
        }
    }
    if (facts.code === 'NOT_FOUND' && !/prior listing|^Confirm the path/i.test(base))
        parts.push('Confirm the path from a prior listing (ops_glob) instead of guessing it.');
    if (facts.code === 'IS_DIRECTORY' && !/Address a file path/i.test(base))
        parts.push('Address a file path, not a directory.');
    // A detailsRef is pageable in both spellings. A job audit id (`j-…`) is read by the same
    // `result` action that pages a retained reference: `Store::validate_id` accepts a `j-` or `r-`
    // prefix around a full 36-character UUID, and `results::run` reads the job and pages its items;
    // only `release` is refused, because a job audit is read-only. An earlier reading of this called
    // job ids unpaginable on the strength of a 19-character fixture id, which that validator rejects
    // for its length rather than for its prefix — so the advice sent models away from the rows they
    // needed and towards re-sending operations that had already been audited.
    const detailsRef = typeof facts.data?.detailsRef === 'string' ? facts.data.detailsRef : '';
    if (detailsRef && !base.includes(detailsRef)) {
        parts.push(detailsRef.startsWith('ref://')
            ? 'The retained result at ' + detailsRef + ' can be paged with ops_result instead of re-running the request.'
            : JOB_AUDIT.test(detailsRef)
                ? 'Page the retained per-operation receipts with ops_result (action:"page", id:' + detailsRef + ') instead of re-running the request.'
                : 'Per-operation receipts are retained under ' + detailsRef + '; correct the rejected operation before sending it again.');
    }
    return parts.join(' ');
}
/** The OS error number survives translation: read it without rewriting the message. */
const OS_ERROR = /\(os error (\d+)\)/;
/** A batch job audit id: the worker pages one exactly like a retained reference. */
const JOB_AUDIT = /^j-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
function detailFor(message) {
    const match = typeof message === 'string' ? OS_ERROR.exec(message) : null;
    return match ? { osError: Number(match[1]) } : undefined;
}
/**
 * A single-file page repeats the same absolute path on every row, which was 48% of a 200-line receipt.
 * The envelope already means "the file this page came from", so the rows can leave it out and the
 * reader resolves `item.path ?? data.path`. Multi-file receipts keep their per-item paths.
 */
/** Tools whose rows all describe one file when they agree on the path. */
const HOISTING_TOOLS = new Set(['inspect_local_file', 'grep']);
function hoistItemPath(tool, data) {
    if (!HOISTING_TOOLS.has(tool) || data.path !== undefined || !Array.isArray(data.items) || data.items.length < 2)
        return data;
    const first = record(data.items[0]);
    if (!first || typeof first.path !== 'string')
        return data;
    const shared = first.path;
    if (!data.items.every((item) => record(item)?.path === shared))
        return data;
    return { ...data, path: shared, items: data.items.map(({ path: _dropped, ...rest }) => rest) };
}
/**
 * A grep page spread over files repeats the absolute path on every match (30.2% of a 120-hit page).
 * Group matches by file: the path is written once per file and the matches keep their order and text.
 * Rebuilding `{...match, path: group.path}` for every group member yields the flat rows the worker sent.
 */
function groupGrepMatches(tool, data) {
    if (tool !== 'grep' || data.path !== undefined || !Array.isArray(data.items) || data.items.length < 2)
        return data;
    const rows = data.items;
    if (!rows.every((item) => record(item) && typeof item.path === 'string' && Number.isSafeInteger(item.line)))
        return data;
    const index = new Map();
    const groups = [];
    for (const item of rows) {
        let at = index.get(item.path);
        if (at === undefined) {
            at = groups.length;
            index.set(item.path, at);
            groups.push({ path: item.path, matches: [] });
        }
        const { path: _path, ...rest } = item;
        groups[at].matches.push(rest);
    }
    if (groups.length < 2)
        return data;
    const { items: _items, ...rest } = data;
    return { ...rest, groups };
}
/**
 * A read_files file entry already names its file in `entry.path`; each line repeats it.
 * Drop the per-line copy only when every line in the entry agrees and the entry carries the
 * same path, so `line.path ?? entry.path` rebuilds exactly what the worker sent.
 */
function hoistReadFilePaths(tool, data) {
    if (tool !== 'read_files' || !Array.isArray(data.items))
        return data;
    let touched = false;
    const items = data.items.map((entry) => {
        if (!record(entry) || typeof entry.path !== 'string' || !Array.isArray(entry.items) || entry.items.length < 2)
            return entry;
        const path = entry.path;
        if (!entry.items.every((line) => record(line)?.path === path))
            return entry;
        touched = true;
        return { ...entry, items: entry.items.map(({ path: _dropped, ...rest }) => rest) };
    });
    return touched ? { ...data, items } : data;
}
/** A per-item receipt gets the same next step as a top-level failure. */
/**
 * Collapse a page once its per-row envelopes outweigh its own text.
 *
 * Measured on this fork: a 200-row page of short lines is 7985 characters as objects and
 * roughly half that joined, and a 200-row page of a real source file saves 62% (22664 -> 8570).
 * 4000 keeps every small fixture intact (three rows are ~126 characters) while collapsing the
 * pages where the envelopes, not the file, are most of the answer.
 */
const JOINED_PAGE_CHARS = 4000;
/**
 * Replace `items` with LF-joined `text` once the envelopes, not the file, are most of the bytes.
 *
 * Only plain numbered rows qualify. A row carrying `truncatedInLine` or `matchByte` keeps the
 * array: those fields explain where a hit sits inside a clipped line, and collapsing the rows
 * into one string would drop exactly the position they were published to give.
 */
function joinCompletePage(tool, data) {
    if (tool !== 'inspect_local_file')
        return data;
    const rows = data.items;
    if (!Array.isArray(rows) || rows.length < 2 || data.truncated === true || typeof data.truncatedBy === 'string')
        return data;
    const first = rows[0];
    if (!record(first) || !Number.isSafeInteger(first.line))
        return data;
    const plain = rows.every((row, index) => record(row) && Object.keys(row).length === 2
        && typeof row.text === 'string' && row.line === first.line + index);
    if (!plain || JSON.stringify(rows).length <= JOINED_PAGE_CHARS)
        return data;
    const { items: _dropped, ...rest } = data;
    return { ...rest, text: rows.map(row => row.text).join('\n') };
}
function decorated(error) {
    const code = typeof error.code === 'string' ? error.code : 'RESULT_UNKNOWN';
    const message = typeof error.message === 'string' ? error.message : '';
    const advice = guidance({ code, message, data: error, state: effect(error, 'none') }, typeof error.nextAction === 'string' ? error.nextAction : undefined);
    const detail = detailFor(message);
    return { ...error, ...(advice ? { nextAction: advice } : {}), ...(detail ? { detail } : {}) };
}
function withItemAdvice(data) {
    if (!Array.isArray(data.items))
        return data;
    let touched = false;
    const items = data.items.map((item) => {
        const error = record(item) && record(item.error);
        if (!error)
            return item;
        touched = true;
        return { ...item, error: decorated(error) };
    });
    return touched ? { ...data, items } : data;
}
function failure(data, code, message, state, nextAction, fallback, recommended) {
    const detail = detailFor(message);
    const policy = errorPolicy(code, state);
    // A recommendation names a concrete call the calling step admits, so it outranks
    // both the worker's prose and this module's per-code defaults.
    const advice = recommended ?? guidance({ code, message, data, state }, nextAction, fallback);
    return { status: policy.status, error: { code, message, effectState: state, retry: policy.retry,
            ...(advice ? { nextAction: advice } : {}), ...(detail ? { detail } : {}) }, ...(data ? { data } : {}) };
}
function coverage(data, complete) {
    const cause = data.truncatedBy === 'time' ? 'time-limit' : data.truncatedBy;
    // The worker reports `none` when it was cut without a named budget; inventing `output-budget`
    // for that told the caller a budget fired when its own row limit did.
    const truncatedBy = cause === 'scan-budget' || cause === 'output-budget' || cause === 'time-limit' || cause === 'row-limit'
        ? cause : undefined;
    // scannedFiles is a scan fact: a row page that never scanned a directory must not report 0 as if it had.
    const matchedFrom = Number.isSafeInteger(data.matchedObserved) ? 'matchedObserved'
        : Number.isSafeInteger(data.matched) ? 'matched'
            : Number.isSafeInteger(data.done) ? 'done' : undefined;
    const skipped = record(data.skipReasons);
    return { ...(Number.isSafeInteger(data.scannedFiles) ? { scannedFiles: count(data.scannedFiles) } : {}),
        matchedCount: count(data.matchedObserved ?? data.matched ?? data.done),
        ...(matchedFrom ? { matchedFrom } : {}),
        isComplete: complete, ...(truncatedBy ? { truncatedBy } : {}),
        ...(skipped ? { skipReasons: skipped } : {}) };
}
/** Coverage belongs to observations; a write batch has no scan facts to report. */
function observed(data) {
    return Number.isSafeInteger(data.scannedFiles) || Number.isSafeInteger(data.matchedObserved)
        || Number.isSafeInteger(data.matched) || Number.isSafeInteger(data.done)
        || typeof data.scanComplete === 'boolean' || typeof data.pageComplete === 'boolean'
        || typeof data.complete === 'boolean' || Boolean(record(data.skipReasons));
}
/** A settled page has nothing left to continue: an advertised nextOffset only invites a call that returns nothing. */
function withoutTrailingCursor(data, settled) {
    if (settled.isComplete !== true || !Number.isSafeInteger(data.nextOffset))
        return data;
    if (data.pageComplete === false || data.complete === false)
        return data;
    const { nextOffset: _dropped, ...rest } = data;
    return rest;
}
/** The worker pins a declaration row's line to its index + 1 and ignores lineNumbers there. */
function withoutDeclarationLines(tool, args, data) {
    if (tool !== 'grep' || record(args)?.outputMode !== 'definitions' || record(args)?.lineNumbers !== false)
        return data;
    if (!Array.isArray(data.items))
        return data;
    let touched = false;
    const items = data.items.map((item) => {
        const row = record(item);
        if (!row || row.line === 0)
            return item;
        touched = true;
        return { ...row, line: 0 };
    });
    return touched ? { ...data, items } : data;
}
/** Incomplete observations without a safe cursor are errors with retained data, never fabricated pages. */
function toOutcomeInner(tool, args, value, surface) {
    const recorded = record(value);
    if (!recorded)
        return failure(undefined, 'RESULT_UNKNOWN', 'The worker did not return a canonical object.', 'unknown');
    let data = groupGrepMatches(tool, hoistItemPath(tool, withoutDeclarationLines(tool, args, recorded)));
    data = hoistReadFilePaths(tool, data);
    data = joinCompletePage(tool, data);
    const error = record(data.error);
    if (error) {
        const code = typeof error.code === 'string' ? error.code : 'RESULT_UNKNOWN';
        const message = typeof error.message === 'string' ? error.message : 'The operation did not return a settled receipt.';
        const state = effect(error, 'unknown');
        const workerNext = typeof error.nextAction === 'string' ? error.nextAction : undefined;
        const retry = errorPolicy(code, state).retry;
        // Local deviation from upstream: this fork carries richer per-code guidance than
        // CHANGE_FIRST, so the generic sentence only fills codes that have none.
        const recommended = nextStepFor(tool, args, { code, message, retry }, data, surface)
            ?? (workerNext === undefined && retry === 'after-input-change'
                && FALLBACK_GUIDANCE[code] === undefined ? CHANGE_FIRST : undefined);
        return failure(data, code, message, state, workerNext, undefined, recommended);
    }
    const action = record(args)?.action;
    if (tool === 'result' && action === 'release' && data.status === 'released' && typeof data.id === 'string') {
        return { status: 'completed', data };
    }
    if (tool === 'result' && action === 'put' && data.status === undefined && typeof data.id === 'string'
        && typeof data.contentHash === 'string' && Number.isSafeInteger(data.total) && Number(data.total) >= 0) {
        return { status: 'completed', data };
    }
    if (data.status !== undefined && !['completed', 'planned', 'partial', 'partial_completion', 'unknown', 'rejected', 'conflict', 'error'].includes(String(data.status))) {
        return failure(data, 'RESULT_UNKNOWN', 'The worker returned an unrecognized execution status.', 'unknown');
    }
    if (data.status === undefined && !(tool === 'stat' && typeof data.exists === 'boolean')
        && !(typeof data.complete === 'boolean' && Array.isArray(data.items))) {
        return failure(data, 'RESULT_UNKNOWN', 'The worker omitted its execution receipt.', 'unknown');
    }
    const next = typeof data.nextAction === 'string' ? data.nextAction : undefined;
    if (data.status === 'unknown' || count(data.unknown) > 0) {
        return failure(data, 'RESULT_UNKNOWN', 'Some effects are unknown; inspect retained observations before any recovery.', 'unknown', next, UNKNOWN_EFFECT_GUIDANCE);
    }
    if (data.status === 'rejected' || data.status === 'conflict' || data.status === 'error') {
        // Nothing in this package reaches this branch: every producer writes a structured error
        // (execution/files.js, native/render.js), and the branch above keeps it. A foreign worker
        // can still report a failure without one, and then the status itself is the fact to pass
        // on — "rejected", "conflict" and "error" are different answers, and a receipt that names
        // its own effectState is not "unknown" either. Saying "effects unknown" sent the model to
        // inspect retained observations that carry no such thing.
        const state = effect(data, 'unknown');
        return failure(data, 'RESULT_UNKNOWN',
            `The worker reported status ${JSON.stringify(String(data.status))} without a structured error.`,
            state, next,
            state === 'unknown' ? UNKNOWN_EFFECT_GUIDANCE
                : 'The receipt states its effect; correct what the status names before re-sending.');
    }
    // Batch summaries intentionally omit audit rows. Successful planning/execution is still complete.
    if (tool === 'batch') {
        if (data.status === 'completed' || data.status === 'planned')
            return { status: 'completed', data };
        // Same rule as the detailsRef branch above: a job audit id pages exactly like a reference.
        return failure(data, 'RESULT_PARTIAL', 'The batch contains failed or unsettled operations; inspect detailsRef.', count(data.done) > 0 ? 'partial' : 'none', next, String(data.detailsRef ?? '').startsWith('ref://') || JOB_AUDIT.test(String(data.detailsRef ?? ''))
            ? 'Inspect the retained per-operation receipts with ops_result (action:"page", id:' + String(data.detailsRef) + '), then re-send only the operations that failed.'
            : 'The per-operation receipts are retained under ' + String(data.detailsRef ?? '(unknown)') + ', which this call cannot page; re-send only the operations that failed.');
    }
    // Stored rows are not echoed by put/release; their own successful operation is complete.
    // `partial_completion` is accepted for these two actions as well: a worker staged before the
    // producer said `status_of(true)` for `put` still answers that way, and the operation itself
    // finished either way. Paging is decided by `action`, never by this status.
    if (tool === 'result' && record(args)?.action !== 'page'
        && (data.status === 'completed' || data.status === 'partial_completion'))
        return { status: 'completed', data };
    if (count(data.failed) > 0) {
        const recommended = nextStepFor(tool, args, { code: 'RESULT_PARTIAL', message: 'Some items failed; inspect each retained receipt.', retry: 'never' }, data, surface);
        const failed = failure(withItemAdvice(data), 'RESULT_PARTIAL', 'Some items failed; inspect each retained receipt.', effect(data, count(data.changed) > 0 ? 'partial' : 'none'), next, 'Inspect each retained receipt, correct the failed items, and re-send only those.', recommended);
        // Whatever the worker already counted stays visible: skipped files are not silence.
        return observed(data) ? { ...failed, coverage: coverage(data, false) } : failed;
    }
    const incomplete = data.complete === false || data.truncated === true || data.scanComplete === false
        || data.pageComplete === false || data.status === 'partial' || data.status === 'partial_completion';
    if (incomplete) {
        const continuation = continuationFor(tool, args, data);
        if (continuation) {
            const recommended = continueReading(continuation);
            return { status: 'partial', data, coverage: { ...coverage(data, false), isComplete: false }, continuation,
                ...(recommended !== undefined ? { nextAction: recommended } : {}) };
        }
        const uncursored = failure(data, 'RESULT_PARTIAL', 'Observation is incomplete and has no safe continuation; refine the request.', effect(data, count(data.changed) > 0 ? 'applied' : 'none'), next);
        return observed(data) ? { ...uncursored, coverage: coverage(data, false) } : uncursored;
    }
    const settledCoverage = { ...coverage(data, true), isComplete: true };
    return { status: 'completed', data: withoutTrailingCursor(data, settledCoverage), ...(typeof data.scanComplete === 'boolean' ? { coverage: settledCoverage } : {}) };
}

/**
 * Delivery seam for the PTC path: the serialized Outcome a program receives, counted once.
 */
export function toOutcome(tool, args, value, surface) {
    const outcome = toOutcomeInner(tool, args, value, surface);
    notePtcDelivery(outcome);
    return outcome;
}
