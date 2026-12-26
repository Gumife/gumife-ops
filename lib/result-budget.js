/** Every number that decides how much of a result is carried inline lives here. */
/**
 * These used to be three unrelated constants: `shells/constants.js` capped one stream at 64,000
 * characters, `shells/output-tail.js` appended 8,000 more from the spill file, and
 * `execution/spill.js` spilled above 8,000 tokens (32,000 characters). Three places, one question.
 */

/** The project's round number for text: measured to hold for ASCII receipts. */
export const CHARS_PER_TOKEN = 4;
/** An inline result stops paying for itself here. */
export const INLINE_BUDGET_TOKENS = 8_000;
/** The same budget in characters. */
export const INLINE_BUDGET_CHARS = INLINE_BUDGET_TOKENS * CHARS_PER_TOKEN;
/** A cut stream keeps its end: that is where a failure explains itself. */
export const TAIL_CHARS = 8_000;
/** One host stream may deliver this much before it is declared lossy (twice the inline budget). */
export const SHELL_STREAM_CHARS = 2 * INLINE_BUDGET_CHARS;
