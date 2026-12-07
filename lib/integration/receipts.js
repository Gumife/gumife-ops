/** Receipts for the read-only scope diagnosis: every finding names what was
 * observed, where, and what to do about it, or says plainly that it was not
 * observed. The shape is additive: `ops_status` keeps its old fields. */
export const RECEIPT_VERSION = 1;
/** Severity is per finding code, so a new code cannot ship without a decision. */
export const ISSUE_SEVERITY = Object.freeze({
    ADMISSION_UNAVAILABLE: 'high',
    HOST_SERVICE_UNAVAILABLE: 'high',
    RUNTIME_UNAVAILABLE: 'high',
    SHELL_UNAVAILABLE: 'high',
    PRESENTATION_MISMATCH: 'high',
    PRESENTATION_UNAVAILABLE: 'high',
    PUBLICATION_UNAVAILABLE: 'medium',
    PRESET_DECLARED_ONLY: 'low',
});
/** What this diagnosis does not look at, and why. Stated rather than implied. */
export const NOT_CHECKED = Object.freeze([
    Object.freeze({ dimension: 'token cost', reason: 'this scope exposes no token meter; counting characters would be an estimate, not a measurement' }),
    Object.freeze({ dimension: 'permission denials', reason: 'approvals and sandbox denials are recorded by the host, not by this plugin' }),
    Object.freeze({ dimension: 'session log health', reason: 'session files belong to the host; this plugin does not read them' }),
]);
/**
 * One finding, with the evidence it rests on.
 *
 * `verified` is true only when the caller actually observed `current`; a
 * finding raised from a caught exception or a configuration value keeps it
 * false so a reader can tell observation from inference.
 */
export function receiptFor(code, message, extra = {}) {
    return {
        code,
        message,
        severity: extra.severity ?? ISSUE_SEVERITY[code] ?? 'medium',
        locator: extra.locator ?? `code:${code}`,
        current: extra.current ?? null,
        suggested: extra.suggested ?? '',
        verified: extra.verified === true,
    };
}
