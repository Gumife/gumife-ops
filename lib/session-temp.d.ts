/**
 * The prefix of the session's result-spill directory.
 *
 * Spills are the plugin's own artefacts, not a place a session is allowed to write, so they
 * sit beside the write fence rather than inside it: one directory holds what the file tools
 * may write, the other holds what this plugin produced and an explicit command may reclaim.
 */
export declare const SPILL_DIR_PREFIX: "dsh-ops-spill-";
/**
 * The directory this session owns below the system temporary root.
 * @param {string} sessionId - the authoritative session identity.
 * @param {string} [tempRoot] - the system temporary root; defaults to `os.tmpdir()`.
 * @returns {string} the absolute path.
 */
export declare function sessionTempDir(sessionId: string, tempRoot?: string): string;
/**
 * The directory this session's result spills live in, beside the write fence.
 * @param {string} sessionId - the authoritative session identity.
 * @param {string} [tempRoot] - the system temporary root; defaults to `os.tmpdir()`.
 * @returns {string} the absolute path.
 */
export declare function spillDir(sessionId: string, tempRoot?: string): string;
/**
 * Create the session's directory if it is missing.
 *
 * A directory that cannot be created is reported as a denied write rather than
 * an exception: the caller's fence has already decided the write is allowed,
 * and the failure to provide the one place it may go is the operator's answer
 * to give, not a crash.
 * @param {string} directory - the absolute directory.
 * @returns {{ok: true}|{ok: false, message: string}} the outcome.
 */
export type SessionTempOutcome = {
    ok: true;
} | {
    ok: false;
    message: string;
};
export declare function ensureSessionTemp(directory: string): SessionTempOutcome;
