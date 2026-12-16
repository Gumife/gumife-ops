/**
 * The private temporary directory one session may write through the file tools.
 *
 * The host sandbox grants the whole system temporary directory to
 * workspace-write on Linux (Landlock's read-write list is `["/dev/null", "/tmp",
 * workspaceRoot]`), so the OS will let a confined command touch another
 * session's temporary files. The plugin cannot change that grant, but it does
 * not have to endorse it: the write fence the file tools enforce is narrower
 * than the one the kernel applies, and every session gets its own directory
 * below the system temp root.
 *
 * The name is derived from the session id, so the same session keeps the same
 * directory across calls and two sessions cannot address each other's. It is
 * created lazily, on the first write the fence allows, and never deleted by the
 * plugin: a later call in the same session may still expect it.
 *
 * @module dsh-ops/session-temp
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
/** The prefix every session directory shares, so an operator can find and prune them. */
const SESSION_TEMP_PREFIX = 'dsh-ops-session-';
/**
 * The prefix of the session's result-spill directory.
 *
 * Spills are the plugin's own artefacts, not a place a session is allowed to write, so they
 * sit beside the write fence rather than inside it: one directory holds what the file tools
 * may write, the other holds what this plugin produced and an explicit command may reclaim.
 */
export const SPILL_DIR_PREFIX = 'dsh-ops-spill-';
/**
 * The directory this session owns below the system temporary root.
 * @param {string} sessionId - the authoritative session identity.
 * @param {string} [tempRoot] - the system temporary root; defaults to `os.tmpdir()`.
 * @returns {string} the absolute path.
 */
export function sessionTempDir(sessionId, tempRoot = tmpdir()) {
    return path.join(tempRoot, `${SESSION_TEMP_PREFIX}${createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 16)}`);
}
/**
 * The directory this session's result spills live in, beside the write fence.
 * @param {string} sessionId - the authoritative session identity.
 * @param {string} [tempRoot] - the system temporary root; defaults to `os.tmpdir()`.
 * @returns {string} the absolute path.
 */
export function spillDir(sessionId, tempRoot = tmpdir()) {
    return path.join(tempRoot, `${SPILL_DIR_PREFIX}${createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 16)}`);
}
export function ensureSessionTemp(directory) {
    try {
        fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
        const info = fs.lstatSync(directory);
        if (!info.isDirectory() || info.isSymbolicLink())
            return { ok: false, message: 'The session temporary directory must be a regular directory, not a link.' };
        return { ok: true };
    }
    catch (error) {
        return { ok: false, message: `could not create the session temporary directory ${directory}: ${String(error !== null && typeof error === 'object' && 'message' in error ? error.message ?? error : error)}` };
    }
}
