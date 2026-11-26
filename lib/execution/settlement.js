/** Maps a worker's nonzero exit into a settled failure, instead of calling every one an executor outage. */

/** The worker exits with 124 when its own time budget elapses; nothing editorial happened. */
const BUDGET_EXIT = 124;

const STDERR_KEEP = 500;
const STDERR_HEAD = 100;

/**
 * Keeps the *tail* of a worker's stderr, as the name says. The last lines carry the
 * failing assertion or the exit reason; the first lines are usually a banner or a
 * license header. Short output is passed through untouched so existing messages and
 * assertions keep their exact shape.
 */
/** The collector window keeps the *tail* of a stream: dsh-subprocess-local/lib/output.js drops leading chunks once maxBytes is exceeded, so the leading bytes never reach this check. */
const WINDOW_NOTE = " (the collector window dropped this stream's leading bytes before this check; what is shown is all that arrived)";

/** A spilled stderr has a byte-complete copy on disk; pointing at it beats describing what was lost. */
function spillNote(spillPath) {
    return typeof spillPath === 'string' && spillPath.length > 0
        ? ` Full stderr: ${spillPath} (the complete stream; the excerpt above is only its last lines)`
        : '';
}

function stderrTail(stderr, lossy, spillPath) {
    const text = typeof stderr === 'string' ? stderr.trim() : '';
    const clipped = lossy === true ? WINDOW_NOTE + spillNote(spillPath) : '';
    if (text.length === 0)
        return ` Worker stderr was empty.${clipped}`;
    if (text.length <= STDERR_KEEP)
        return ` Worker stderr: ${text}${clipped}`;
    const omitted = text.length - STDERR_KEEP;
    const head = text.slice(0, STDERR_HEAD);
    const tail = text.slice(-(STDERR_KEEP - STDERR_HEAD));
    return ` Worker stderr (${omitted} of ${text.length} chars omitted, head kept 100): ${head}\n…[${omitted} chars omitted]…\n${tail}${clipped}`;
}

/** A timeout is not a broken executor: the request has to get smaller, and the guidance says so. */
export function workerSettlement(result, mutates) {
    const exit = result.exitCode;
    const tail = stderrTail(result.stderr, result.stderrLossy, result.stderrSpillPath);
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
