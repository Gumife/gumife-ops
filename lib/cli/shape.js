/** Two questions every human report has to answer about a value it cannot use: what is it, and
 * is it a measurement at all. A report that prints `undefined` or `0` for either one is worse
 * than one that says it does not know, because the reader cannot tell the two apart. */

/** What a value is, named the way a report can print it.
 * @param value - any value.
 * @returns the type name, or `array` / `null`.
 */
export function kindOf(value) {
    if (value === null)
        return 'null';
    if (Array.isArray(value))
        return 'array';
    return typeof value;
}

/** A measurement, or the word for one the record does not carry.
 * @param value - the recorded number.
 * @returns the number as text, or `unknown`.
 */
export function counted(value) {
    return Number.isFinite(value) ? String(value) : 'unknown';
}

/**
 * Which fast path a channel record describes.
 *
 * `parent` is the shell kept alive between calls and shares the channel with the resident
 * worker, so it is just as fast; a missing value means the channel was never used. Rendering
 * either one as `one-shot` told the operator the fast path was off when it was not.
 * @param path - the recorded `state.path`.
 * @returns the canonical kind.
 */
export function channelPathKind(path) {
    return path === 'resident' ? 'resident' : path === 'parent' ? 'parent' : path === 'one-shot' ? 'one-shot' : 'unused';
}
