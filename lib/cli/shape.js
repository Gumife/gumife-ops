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
