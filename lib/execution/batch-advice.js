import { record } from './boundary.js';

/** The single sentence ops-batch returns for every overlap refusal. */
const OVERLAP_MESSAGE = 'Protected, overlapping, cyclic or dependent batch paths';

/** Batch operands are root-relative with forward slashes; mirror that here. */
function normalize(value) {
    if (typeof value !== 'string' || value === '')
        return undefined;
    return value.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

/** Same rule as ops-files::paths::overlaps: case-insensitive, equal or nested. */
function overlaps(a, b) {
    const left = a.toLowerCase(), right = b.toLowerCase();
    return left === right || left.startsWith(right + '/') || right.startsWith(left + '/');
}

function summary(operation) {
    const from = normalize(operation?.path) ?? '?';
    const to = normalize(operation?.to);
    return String(operation?.op ?? 'operation') + ' ' + from + (to === undefined ? '' : ' -> ' + to);
}

/**
 * Name the operand the batch worker refused, when it refused for the generic reason.
 *
 * The native preflight rejects a batch whose operands repeat (copy A->B then move B->C)
 * or touch a protected path, and reports one fixed sentence for every case. The request
 * is already in hand, so the host can say which line collided instead of leaving the
 * model to re-read its own batch and guess.
 */
export function describeBatchOverlap(operations, protect) {
    if (!Array.isArray(operations))
        return undefined;
    const guarded = (Array.isArray(protect) ? protect : []).map(normalize).filter(path => path !== undefined);
    const touched = [];
    for (const [index, operation] of operations.entries()) {
        if (!record(operation))
            continue;
        const operands = [normalize(operation.path), normalize(operation.to)].filter(path => path !== undefined);
        for (const path of operands) {
            const guardedHit = guarded.find(entry => overlaps(path, entry));
            if (guardedHit !== undefined)
                return '"' + path + '" in operation ' + String(index + 1) + ' (' + summary(operation)
                    + ') overlaps the protected path "' + guardedHit + '".';
            const prior = touched.find(entry => overlaps(path, entry.path));
            if (prior !== undefined)
                return '"' + path + '" in operation ' + String(index + 1) + ' (' + summary(operation)
                    + ') was already used by operation ' + String(prior.index + 1) + ' (' + prior.summary
                    + '). Split the dependent operations into separate batches.';
            touched.push({ path, index, summary: summary(operation) });
        }
    }
    return undefined;
}

/**
 * Add the named collision to the worker's overlap refusal. Every other failure,
 * including a PATH_RESTRICTED refusal this module cannot explain, passes through
 * unchanged: a guess here would be worse than the generic sentence.
 */
export function withBatchOverlapAdvice(value, args) {
    const error = record(value) ? value.error : undefined;
    if (!record(error) || error.code !== 'PATH_RESTRICTED' || typeof error.message !== 'string'
        || !error.message.includes(OVERLAP_MESSAGE))
        return value;
    const description = describeBatchOverlap(args?.operations, args?.protect);
    if (description === undefined)
        return value;
    return { ...value, error: { ...error, message: error.message + ': ' + description } };
}
