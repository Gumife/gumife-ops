/** Maps a worker's nonzero exit into a settled failure, instead of calling every one an executor outage. */

/** The worker exits with 124 when its own time budget elapses; nothing editorial happened. */
const BUDGET_EXIT = 124;

function stderrTail(stderr) {
    const text = typeof stderr === 'string' ? stderr.trim() : '';
    return text.length > 0 ? ` Worker stderr: ${text.slice(0, 500)}` : ' Worker stderr was empty.';
}

/** A timeout is not a broken executor: the request has to get smaller, and the guidance says so. */
export function workerSettlement(result, mutates) {
    const exit = result.exitCode;
    const tail = stderrTail(result.stderr);
    if (exit === BUDGET_EXIT)
        return mutates
            ? { code: 'RESULT_UNKNOWN', phase: 'execute', effectState: 'unknown',
                message: `The worker stopped at its time budget (exit 124) before settling; whether the write landed is unknown.${tail}`,
                nextAction: 'Inspect the target path with a read before retrying; the write may or may not have landed.' }
            : { code: 'TIMEOUT', phase: 'execute', effectState: 'none',
                message: `The worker stopped at its time budget (exit 124) before returning a result; no files were changed.${tail}`,
                nextAction: 'Narrow the request — a smaller path, a tighter glob, or a smaller page — and retry; the executor is healthy and only ran out of its time budget.' };
    return mutates
        ? { code: 'RESULT_UNKNOWN', phase: 'execute', effectState: 'unknown',
            message: `Worker exited with code ${exit} instead of returning a settled result; inspect postconditions before retrying.${tail}` }
        : { code: 'EXECUTOR_UNAVAILABLE', phase: 'execute', effectState: 'none',
            message: `Worker exited with code ${exit} instead of returning a settled result; no files were changed.${tail}` };
}
