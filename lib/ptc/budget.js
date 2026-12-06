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
export function schemaBudget({ loadedChars, addChars, maxLoadedChars }) {
    const after = Math.max(0, loadedChars) + Math.max(0, addChars);
    if (!(typeof maxLoadedChars === 'number' && maxLoadedChars > 0))
        return { allowed: true, after };
    return { allowed: after <= maxLoadedChars, after, limit: maxLoadedChars };
}
