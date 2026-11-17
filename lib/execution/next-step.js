/** Executor-layer guidance: a failure names the next step its own code implies. */

/**
 * The default "correct the request or restore host authority" sentence is only true for
 * permission failures. Every other code here has a different cause, and a timeout in
 * particular leaves a healthy executor waiting for a smaller request.
 */
const CODE_GUIDANCE = Object.freeze({
    TIMEOUT: 'Narrow the request — a smaller path, a tighter glob, or a smaller page — and retry; the executor is healthy and only ran out of its time budget.',
    ABORTED: 'The call was cancelled before it settled and nothing was changed; re-issue it if the cancellation was unintended.',
    OUTPUT_LIMIT: 'Ask for less — a smaller page, a tighter filter, or a narrower path range — so the output fits the byte budget.',
    EXECUTOR_UNAVAILABLE: 'Check the executor configuration — the shell path, the worker binary, the DSH policy — before retrying; the request is not the cause.',
    POLICY_DENIED: 'Correct the request or restore host authority.',
    ACCESS_DENIED: 'Correct the request or restore host authority.',
});

const REQUEST_GUIDANCE = 'Correct the request before re-sending it; no files were changed.';
const UNKNOWN_EFFECT_GUIDANCE = 'Inspect the result; do not blindly retry after an unknown effect.';

/** An unknown effect outranks the code: a possible write needs a read first. */
export function nextStepFor(code, effectState = 'none') {
    if (effectState === 'unknown')
        return UNKNOWN_EFFECT_GUIDANCE;
    return CODE_GUIDANCE[code] ?? REQUEST_GUIDANCE;
}
