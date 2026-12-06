/**
 * Per-session ceiling on loaded tool-schema characters.
 *
 * The resident set is not counted: it is published whether or not this loader is
 * used, so charging it to the budget would only shrink what a load may add. A
 * missing or zero ceiling keeps the historical behaviour (no budget).
 *
 * @param {{ loadedChars: number, addChars: number, maxLoadedChars?: number }} input
 * @returns {{ allowed: boolean, after: number, limit?: number }} the verdict
 */
/**
 * Receipt fields a successful load adds: only what is actually configured.
 *
 * An `undefined` value is not lossless JSON, and the host rejects a receipt that
 * carries one — so an absent ceiling contributes no keys at all.
 */
export function loadReceipt(verdict) {
    if (verdict === undefined || verdict.limit === undefined)
        return {};
    return { loadedChars: verdict.after, maxLoadedChars: verdict.limit };
}
export function schemaBudget({ loadedChars, addChars, maxLoadedChars }) {
    const after = Math.max(0, loadedChars) + Math.max(0, addChars);
    if (!(typeof maxLoadedChars === 'number' && maxLoadedChars > 0))
        return { allowed: true, after };
    return { allowed: after <= maxLoadedChars, after, limit: maxLoadedChars };
}
