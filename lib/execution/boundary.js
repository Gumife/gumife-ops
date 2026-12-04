export function record(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function errorText(error) {
    return String(record(error) ? error.message ?? error : error);
}
/**
 * One line of the underlying failure, for a message a caller would otherwise have to guess at.
 * An unexpected throw used to be reported as a bare EXECUTOR_UNAVAILABLE, so a misconfigured
 * authority root reached the model as "the executor is unavailable" with no trace of the cause.
 * @param error - anything that reached a catch block.
 * @param limit - hard character bound, so a wrapped host error cannot flood a tool result.
 */
export function errorDetail(error, limit = 400) {
    const text = errorText(error).replace(/\s+/gu, ' ').trim();
    return text.length > limit ? `${text.slice(0, limit)}\u2026` : text;
}
