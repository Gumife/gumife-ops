import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureSessionTemp, spillDir } from '../session-temp.js';
/**
 * A result larger than this is written to the session directory, not carried.
 *
 * The budget is a token estimate rather than a byte count: 8,000 tokens is where an
 * inline result starts to crowd out the work it describes, and four characters per
 * token is the round number text with some JSON punctuation lands near.
 */
import {
    CHARS_PER_TOKEN as CHARS_PER_TOKEN_BUDGET,
    INLINE_BUDGET_CHARS,
    INLINE_BUDGET_TOKENS,
} from '../result-budget.js';
import { renderNative } from '../projections/native/render.js';
/** The budget lives in `result-budget.js`; these names stay for callers and declarations. */
export const CHARS_PER_TOKEN = CHARS_PER_TOKEN_BUDGET;
export const SPILL_THRESHOLD_TOKENS = INLINE_BUDGET_TOKENS;
export const SPILL_THRESHOLD_CHARS = INLINE_BUDGET_CHARS;
/**
 * Estimate the token mass of serialized JSON.
 *
 * Four characters per token holds for ASCII only. A Chinese character is about one
 * token by itself, so UTF-16 length under-counts a CJK receipt by up to four times:
 * 29,000 characters of Chinese is roughly 21,000 tokens, which is 2.6 times this
 * budget while the derived character figure calls it 9% short of it.
 */
export function estimatedTokens(text) {
    let ascii = 0;
    let wide = 0;
    for (const character of text) {
        if (character.codePointAt(0) < 0x80)
            ascii += 1;
        else
            wide += 1;
    }
    return Math.ceil(ascii / CHARS_PER_TOKEN) + wide;
}
/** Rows kept in the receipt; the rest stay readable through the spilled file. */
export const PREVIEW_ITEMS = 5;
/**
 * Token mass of the text the model would see, computed by the same renderer that produces it.
 * A renderer failure returns Infinity so the decision stays on the safe side (spill).
 */
export function renderedTokens(tool, args, value) {
    try {
        return estimatedTokens(renderNative(tool, args, value));
    }
    catch {
        return Number.POSITIVE_INFINITY;
    }
}
/**
 * Whether a settled read is large enough to hand over as a file.
 *
 * Only row-shaped reads qualify: a spilled object without `items` would have
 * no preview, and a read-only scope may not write at all.
 */
export function shouldSpill(value, measure) {
    const status = value?.status;
    if (status !== 'completed' && status !== 'partial')
        return false;
    if (!Array.isArray(value.items) || value.items.length <= PREVIEW_ITEMS)
        return false;
    // A result the worker already stored carries a reference, and the model pages it by
    // that reference. A second copy on disk would give the same rows two retrieval paths,
    // one of which goes stale as soon as the session temp is reclaimed.
    if (value.reference !== undefined || value.referenceRoot !== undefined)
        return false;
    try {
        // What the model pays for is the rendered text, not the JSON envelope: a hundred rows carry
        // their path once in the render and a hundred times in the JSON. A caller that can render
        // passes its own measure; without one the serialized size stays the conservative default.
        const tokens = typeof measure === 'function' ? measure(value) : estimatedTokens(JSON.stringify(value));
        return tokens > SPILL_THRESHOLD_TOKENS;
    }
    catch {
        return false;
    }
}
/**
 * Keep a bounded preview in the receipt and write the full value to the session's
 * private temporary directory. Any failure returns the value untouched: spilling
 * is a convenience, never a condition for the read to succeed.
 */
export function spillResult(value, { tool, args, sessionId, readOnly, measure }) {
    if (readOnly === true || typeof sessionId !== 'string' || sessionId.length === 0 || !shouldSpill(value, measure))
        return value;
    try {
        // The write fence directory belongs to the session, not to this plugin: a spill written
        // there is invisible to the reclaim inventory and can never be removed without deleting a
        // directory the file tools still expect. The spill directory sits beside it and is listed
        // as a reclaimable row of its own.
        const directory = spillDir(sessionId);
        ensureSessionTemp(directory);
        const name = 'spill-' + createHash('sha256').update(String(tool) + '\u0000' + JSON.stringify(args ?? null)).digest('hex').slice(0, 12) + '.json';
        const file = path.join(directory, name);
        const text = JSON.stringify(value);
        fs.writeFileSync(file, text, { mode: 0o600 });
        // The receipt shows the first few rows, so the resume position must follow what the
        // receipt actually delivered. Leaving the worker's own nextOffset here pointed past the
        // rows that were dropped from the receipt: a caller following it skipped them silently.
        const first = Number(args?.offset ?? 1) || 1;
        const delivered = first + PREVIEW_ITEMS;
        const nextOffset = Math.min(value.nextOffset ?? delivered, delivered);
        // The same rule applies to a file list: the receipt shows PREVIEW_ITEMS files, so the
        // resume index has to point at the first file it did not show. Leaving the worker's own
        // nextIndex there made the projection refuse a continuation (it requires
        // nextIndex === items.length) and told the caller to resume from the end of the request.
        const deliveredFiles = Number.isInteger(value.nextIndex) && Number.isInteger(value.total) && value.total > PREVIEW_ITEMS
            ? { nextIndex: PREVIEW_ITEMS, pending: Math.max(0, value.total - PREVIEW_ITEMS) }
            : {};
        return { ...value, ...deliveredFiles, items: value.items.slice(0, PREVIEW_ITEMS), nextOffset, spillPath: file, spillBytes: text.length,
            omittedItems: value.items.length - PREVIEW_ITEMS,
            nextAction: 'The full result was written to ' + file + '; read it with ops_inspect_local_file offset/limit.' + (typeof value.nextAction === 'string' ? ' ' + value.nextAction : '') };
    }
    catch {
        return value;
    }
}
