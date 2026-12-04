/**
 * Restore the sandbox's own per-session temporary directory before a confined command starts.
 *
 * The Windows confinement provider builds `--temp <dir>` into the argv it hands back and remembers
 * that path for the session. It never checks that the directory still exists. When something
 * removes it (a reclaimer, a manual prune, a cleanup run), `windows-acl-run` exits 127 before the
 * command starts — and because the launcher is shared, every later command in that session fails
 * the same way, reporting a runtime failure that is really a missing directory. Re-creating the
 * directory restores a grant that already exists: no new authority is minted, an existing one is
 * made addressable again.
 *
 * @module dsh-ops/confined-temp
 */
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { windowsCacheLocation } from '../kernel/result-storage.js';

const messageOf = (error) =>
    error !== null && typeof error === 'object' && 'message' in error ? String(error.message) : String(error);

/**
 * Make the `--temp` root named in a confined argv exist, if it is one of ours to make.
 *
 * Refuses anything that is not a direct child of the system temporary root: walking caller paths
 * is exactly what this function must not do.
 *
 * @param {string[]} argv - the argv the confinement provider returned.
 * @param {object} [options] - `tempRoot`, `exists` and `mkdir` overrides, for tests.
 * @returns {{ ensured: boolean, root?: string, present?: boolean, error?: string }}
 */
export function ensureConfinedTemp(argv, options = {}) {
    const location = windowsCacheLocation(Array.isArray(argv) ? argv : []);
    if (!location)
        return { ensured: false };
    const root = location.root;
    const exists = options.exists ?? (target => fs.existsSync(target));
    const mkdir = options.mkdir ?? (target => fs.mkdirSync(target, { mode: 0o700 }));
    let parent;
    try {
        parent = path.resolve(options.tempRoot ?? fs.realpathSync(tmpdir()));
    }
    catch {
        return { ensured: false, root, error: 'the system temporary root is unreadable' };
    }
    if (path.dirname(path.resolve(root)) !== parent)
        return { ensured: false, root, error: 'the confined temp root is not a direct child of the system temporary root' };
    if (exists(root))
        return { ensured: false, root, present: true };
    try {
        mkdir(root);
    }
    catch (error) {
        return { ensured: false, root, error: 'could not recreate ' + root + ': ' + messageOf(error) };
    }
    try {
        const info = fs.lstatSync(root);
        if (!info.isDirectory() || info.isSymbolicLink())
            return { ensured: false, root, error: root + ' is not a regular directory' };
    }
    catch (error) {
        return { ensured: false, root, error: 'could not inspect ' + root + ': ' + messageOf(error) };
    }
    return { ensured: true, root };
}
