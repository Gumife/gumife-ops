const policy = (status, retry) => Object.freeze({ status, retry });
const rejected = policy('rejected', 'never');
const invalid = policy('error', 'after-input-change');
const changed = policy('error', 'after-state-change');
const settled = policy('error', 'never');
const unknown = policy('unknown', 'never');
/** Stable native/host codes retain their spelling. This table does not change current wire errors. */
const ERROR_POLICIES = Object.freeze({
    POLICY_DENIED: rejected,
    PUBLICATION_DENIED: rejected,
    CREDENTIAL_DENIED: rejected,
    PATH_RESTRICTED: rejected,
    REVISION_CONFLICT: policy('conflict', 'after-state-change'),
    INVALID_ARGUMENT: invalid,
    EDIT_CONFLICT: invalid,
    SEARCH_STALE: invalid,
    NOT_FOUND: invalid,
    IS_DIRECTORY: invalid,
    OUTPUT_LIMIT: invalid,
    CROSS_DEVICE: invalid,
    ERR_INVALID_ENCODING: invalid,
    TABLE_PARSE_ERROR: invalid,
    DOCUMENT_PARSE_ERROR: invalid,
    // Emitted by the native worker and therefore reachable by a caller, but never listed here:
    // the listing test only scanned `failure('X')` in lib/, so a code that only Rust produces
    // stayed invisible to it. Each is classified by whether the operation could have taken
    // effect before it failed.
    DEADLINE_EXCEEDED: unknown,
    QUOTA_EXCEEDED: unknown,
    CACHE_PURGE_FAILED: unknown,
    ARCHIVE_MEMBER_UNSUPPORTED: rejected,
    PROTOCOL_VERSION: rejected,
    PRELOAD_FULL: settled,
    // Explicit exception, documented here because the Bash contract differs from the generic rule:
    // a command that ran to completion and exited nonzero keeps `effectState: 'unknown'` (a write
    // may have succeeded before the exit) yet reports `retry: 'after-input-change'` (inspect the
    // exit code and output, correct the command or its inputs, then run it again). The producer is
    // `src/shells/failure.ts`, which applies the exception when it emits `EXIT_CODE`; this entry
    // records the code's intended advice so it stays discoverable and cannot be reclassified by
    // accident. The exception is narrow: timeouts, cancellation, signal death, permission/policy
    // refusals and spawn/runtime failures keep their own codes and never become `EXIT_CODE`.
    // Effects still dominate inside `errorPolicy`, so an `EXIT_CODE` lookup with
    // `effectState: 'unknown'` still answers `unknown`/`never`; only the Bash failure payload
    // carries the exception.
    EXIT_CODE: invalid,
    UNSUPPORTED_DOCUMENT: settled,
    FILE_CHANGED: changed,
    REFERENCE_EXPIRED: changed,
    AUTHORITY_CHANGED: changed,
    ACCESS_DENIED: changed,
    EXECUTOR_UNAVAILABLE: changed,
    JOB_BUSY: policy('error', 'bounded-transient'),
    CALL_LIMIT: policy('error', 'after-state-change'),
    CANCELLED: settled,
    METADATA_UNSUPPORTED: settled,
    LOCK_UNSUPPORTED: settled,
    PATH_CHANGED: changed,
    IO_ERROR: settled,
    SYNC_FAILED: settled,
    CLEANUP_FAILED: settled,
    RESULT_PARTIAL: settled,
    // These three were already on the wire before this table listed them: `files.js`, `jobs.js`
    // and `shells/failure.js` emit them, and `errorPolicy()` answered `settled` for each by
    // falling through. Naming them changes no answer; it stops the published contract from
    // claiming a tool cannot return a code it does return.
    TIMEOUT: settled,
    ABORTED: settled,
    INVALID_BASH_ARGUMENT: settled,
    // The message names the fix (call `load_sdk`), but the retry advice is unchanged: it answered
    // `settled` by fallback before, and widening advice is a separate decision, not documentation.
    SDK_NOT_LOADED: settled,
    EXECUTION_RESTRICTED: unknown,
    RESULT_UNKNOWN: unknown,
});
/** Every code this table knows, in declaration order; the contract generator reads it. */
export const ERROR_CODES = Object.freeze(Object.keys(ERROR_POLICIES));

/** Effects dominate retry advice: a failed receipt never licenses replaying a possible write. */
export function errorPolicy(code, effectState = 'none') {
    if (effectState === 'unknown' || code === 'RESULT_UNKNOWN' || code === 'EXECUTION_RESTRICTED')
        return unknown;
    if (effectState !== 'none')
        return settled;
    return Object.hasOwn(ERROR_POLICIES, code) ? ERROR_POLICIES[code] : settled;
}
