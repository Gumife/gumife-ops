/** One-shot worker transport. Only trusted bridge code supplies envelope metadata and budgets. */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { chmodSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { dshHome, indexCachePath } from '../paths.js';
export const WORKER_TIMEOUT_MS = 30000;
/** Hard ceiling for an operator-configured worker budget; the envelope clamps to it. */
export const MAX_WORKER_TIMEOUT_MS = 600000;
/** Ceiling the envelope will accept; also how much stdout the host collects, so a normal page
 *  never loses bytes on the way out. Validation rejects anything larger. */
export const WORKER_OUTPUT_BYTES = 128 * 1024;
/**
 * What a continuation page may return, once the caller has already decided it wants more.
 *
 * Measured on a 985 KB file: at 32 KiB every page the whole read took 44 calls, at 128 KiB it took
 * 11, and the two differed by under 2% in total characters — the saving is in the first page (an
 * early stop is cheap), not in the rest. So the first page keeps the small default and a
 * continuation gets this, which halves the round trips a deliberate full read pays for.
 */
export const CONTINUE_PAGE_BYTES = 64 * 1024;
/**
 * Search results are items, not lines: one match can be a whole long line, so the same byte
 * budget yields far fewer rows than a file page does. Give search its own first-page value
 * rather than pretending one number fits both granularities.
 */
export const SEARCH_FIRST_PAGE_BYTES = 64 * 1024;
/** A search the caller already committed to continuing gets the hard ceiling. */
export const SEARCH_CONTINUE_PAGE_BYTES = 128 * 1024;
/** What a worker is asked to produce when no caller names a budget.
 *
 *  The ceiling says "never exceed", not "always deliver": measured p90 output on this host is
 *  23 936 characters, so ordinary calls are unaffected while the tail that used to arrive as one
 *  98 899-character page (~30k tokens, still `partial`) is spread over pages instead. */
export const DEFAULT_OUTPUT_BUDGET_BYTES = 32 * 1024;
const INDEX_CACHE_MODE = 0o700;
const hostIndexCacheFs = {
    mkdir: (path, options) => { mkdirSync(path, options); },
    chmod: (path, mode) => { chmodSync(path, mode); },
    lstat: (path) => lstatSync(path),
    realpath: (path) => realpathSync(path),
};
/**
 * Resolves and prepares the optional index cache directory.
 *
 * Disabled unless the operator turned `indexCache` on. The path is inspected
 * before anything is created or chmod'ed: an existing symlinked `dsh-ops` or
 * `index-cache` (or a path that resolves outside the home) is refused without
 * touching its target, because `chmod` follows a symlink. Every failure (no
 * home, EACCES, ENOSPC, a path that is not a directory) returns `null`: indexing
 * is an optimisation, never a reason for a search to fail, and the worker keeps
 * walking whenever the field is absent. On POSIX the mode is forced after
 * `mkdir` so an existing directory with a wider mode is narrowed, not trusted;
 * on Windows Node cannot set an ACL, so the directory inherits the
 * `%USERPROFILE%` ACL and only the read-only attribute is controlled. A
 * same-user swap of the path between the inspection and the chmod is outside
 * this best-effort check; the final `realpath` assertion still rejects a cache
 * that does not resolve to the home.
 * @param {object} [options] - enable switch, home override and test fs.
 * @returns {string | null} the cache directory, or `null` to omit the field.
 */
function indexCacheDir(options = { enabled: false }) {
    if (!options.enabled)
        return null;
    const fileSystem = options.fs ?? hostIndexCacheFs;
    const home = options.home ?? dshHome();
    try {
        const dir = indexCachePath(home);
        // 1. Inspect before mutating. `chmod` follows a symlink, so an existing
        //    symlinked `dsh-ops` or `index-cache` must be refused before `mkdir` or
        //    `chmod` can touch its target.
        for (const candidate of [path.dirname(dir), dir]) {
            const info = existing(fileSystem, candidate);
            if (info === null)
                continue;
            if (!info.isDirectory() || info.isSymbolicLink())
                return null;
        }
        // 2. Create only the missing layers, then re-check that the leaf is still a
        //    real directory before changing its mode.
        fileSystem.mkdir(dir, { recursive: true, mode: INDEX_CACHE_MODE });
        const leaf = fileSystem.lstat(dir);
        if (!leaf.isDirectory() || leaf.isSymbolicLink())
            return null;
        fileSystem.chmod(dir, INDEX_CACHE_MODE);
        // 3. Whatever happened above, the cache must still resolve to exactly
        //    `<resolved home>/dsh-ops/index-cache`.
        const expected = path.join(fileSystem.realpath(home), 'dsh-ops', 'index-cache');
        if (fileSystem.realpath(dir) !== expected)
            return null;
        return dir;
    }
    catch {
        return null;
    }
}
/** One `lstat` where a missing path is a normal answer, not a failure. */
function existing(fileSystem, candidate) {
    try {
        return fileSystem.lstat(candidate);
    }
    catch {
        return null;
    }
}
export function indexCacheRequest(options) {
    const dir = indexCacheDir(options);
    return dir ? { cache_dir: dir } : {};
}
export function workerEnvelope(component, request, timeoutMs = WORKER_TIMEOUT_MS, storage) {
    timeoutMs ??= WORKER_TIMEOUT_MS;
    const timeout = Math.max(1, Math.trunc(timeoutMs));
    // `bash` frames carry the same shape: the worker dispatches them by tool name.
    if (!['file', 'ptc', 'bash'].includes(component) || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeout > 2147483647) {
        throw new TypeError('Invalid internal worker component or timeout');
    }
    return { version: 1, requestId: randomUUID(), component,
        budget: { timeoutMs: Math.min(timeout, MAX_WORKER_TIMEOUT_MS), maxBytes: DEFAULT_OUTPUT_BUDGET_BYTES }, request, ...(storage ? { storage } : {}) };
}
