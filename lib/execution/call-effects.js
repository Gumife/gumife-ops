/**
 * Whether one file-tool call can change user data.
 *
 * The failure paths use this answer to choose between "nothing changed" and "check
 * the audit records". Reporting a call that only read as unknown makes the model
 * re-verify work that never happened, and the two read-only shapes are real:
 * `result` with `action: page` serves an existing page, and `batch` with
 * `action: plan` computes revisions and sizes without applying anything.
 *
 * Everything else mutates, including a call whose action is missing: an unknown
 * shape must be reported as possible effect, never as none.
 *
 * @module dsh-ops/execution/call-effects
 */
/**
 * @param {string} tool - the file-tool name.
 * @param {object} [args] - the validated arguments.
 * @returns {boolean} whether the call may have changed user data.
 */
export function callMutates(tool, args) {
    if (tool === 'result')
        return args?.action !== 'page';
    if (tool === 'batch')
        return args?.action !== 'plan';
    return true;
}
