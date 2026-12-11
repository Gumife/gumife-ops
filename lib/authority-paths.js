import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
export function inside(root, target) {
    const relative = path.relative(path.resolve(root), path.resolve(target));
    return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}
/**
 * Canonical anchors already resolved in this process.
 *
 * The anchors are the workspace root and the configured write roots: a handful of paths that
 * every file call re-resolves, and one `realpathSync` per call is the largest single syscall
 * the plugin still makes. Bounded so a long session cannot grow it without limit; an anchor
 * that gains a symlink after its first call keeps the earlier spelling until the process
 * restarts, the same rule the credential list follows.
 */
const anchorCache = new Map();
const ANCHOR_CAP = 64;
export function canonicalAnchor(root) {
    const key = String(root);
    const hit = anchorCache.get(key);
    if (hit !== undefined)
        return hit;
    let resolved;
    try {
        resolved = fs.realpathSync.native(root);
    }
    catch {
        resolved = path.resolve(root);
    }
    if (anchorCache.size >= ANCHOR_CAP)
        anchorCache.delete(anchorCache.keys().next().value);
    anchorCache.set(key, resolved);
    return resolved;
}
/** Never realpath a model-selected parent or leaf, even if it already exists. */
export function anchoredPath(target, anchors) {
    const anchor = anchors.filter(root => inside(root, target)).sort((a, b) => b.length - a.length)[0];
    return anchor ? path.join(canonicalAnchor(anchor), path.relative(anchor, target)) : target;
}
/**
 * The one sentence an explicit grant gets when it cannot be one.
 *
 * A missing root used to escape as the raw `ENOENT: … realpath '…'` from `realpathSync.native`, which
 * names no setting and reads as an infrastructure failure; the model was then told the executor was
 * broken (#M6's sibling). The reason travels with the configured value, so the fix is visible in the
 * sentence: create the directory, point the setting somewhere that exists, or drop the grant.
 */
function invalidRoot(root, reason) {
    return new Error(`SANDBOX_INVALID_ROOT: additional writable root must be an existing physical directory: ${JSON.stringify(root)} (${reason})`);
}
/** Explicit grants must name existing physical directories, matching DSH 0.2.2. */
export function additionalWriteRoots(policy) {
    return (policy.additionalWritableRoots ?? []).map(root => {
        let physical;
        try {
            physical = fs.realpathSync.native(root);
        }
        catch (error) {
            const code = error?.code ?? error?.name ?? 'unknown';
            throw invalidRoot(root, code === 'ENOENT' || code === 'ENOTDIR' ? `the path does not exist, ${code}` : `cannot be resolved, ${code}`);
        }
        let directory = false;
        try {
            directory = fs.statSync(physical).isDirectory();
        }
        catch (error) {
            throw invalidRoot(root, `resolved to ${JSON.stringify(physical)} but cannot be inspected, ${error?.code ?? error?.name ?? 'unknown'}`);
        }
        if (!directory || physical !== path.resolve(root)) {
            throw invalidRoot(root, directory
                ? `resolves to ${JSON.stringify(physical)}, not the configured spelling`
                : `resolves to ${JSON.stringify(physical)}, which is not a directory`);
        }
        return physical;
    });
}
export function sessionAnchors(policy, cwd) {
    return [policy.workspaceRoot, ...additionalWriteRoots(policy), ...(cwd ? [cwd] : []), tmpdir(), ...(process.platform === 'win32' ? [] : ['/tmp'])];
}
/** Compare every host-owned authority field before admitting a prepared action. */
export function sameAuthority(left, right) {
    // The extra roots are a set: reordering them in the config file changes nothing about which
    // files may be written, so it must not read as a new authority and trigger a re-resolve.
    const roots = (policy) => JSON.stringify([...(policy.additionalWritableRoots ?? [])].sort());
    return left.mode === right.mode && left.workspaceRoot === right.workspaceRoot
        && roots(left) === roots(right);
}
/** Trusted fixed file operations accept the workspace, explicit grants and private session temp. */
export function fileWriteRoots(policy, privateTemp, cwd) {
    const anchors = sessionAnchors(policy, cwd);
    return [canonicalAnchor(policy.workspaceRoot), anchoredPath(privateTemp, anchors),
        ...additionalWriteRoots(policy)];
}
