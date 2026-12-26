import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
export function inside(root, target) {
    const relative = path.relative(path.resolve(root), path.resolve(target));
    return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}
/**
 * Resolve as much of a path as exists, keeping the rest as written.
 *
 * `realpathSync` throws for the first missing component, and falling back to the literal spelling
 * there produced a path in a different shape from the anchors it is compared against: a workspace
 * under an 8.3 short name resolves to its long form while a not-yet-created child stayed short, so
 * `inside` called a path that is plainly within the workspace an outside one and the operation was
 * raised to danger-full-access. Resolving the nearest existing ancestor keeps both sides in one
 * shape, and a missing leaf stays exactly as the caller wrote it.
 */
function resolveThroughExisting(target) {
    let current = path.resolve(target), suffix = '';
    for (;;) {
        try {
            const real = fs.realpathSync.native(current);
            return suffix === '' ? real : path.join(real, suffix);
        }
        catch {
            const parent = path.dirname(current);
            if (parent === current)
                return path.resolve(target);
            const base = path.basename(current);
            suffix = suffix === '' ? base : path.join(base, suffix);
            current = parent;
        }
    }
}
/** The shape of an 8.3 short component: at most eight characters, a tilde and a number. */
const SHORT_NAME = /^[^~]{1,8}~\d+$/u;
/**
 * Whether two spellings name the same entry.
 *
 * A resolved path differs from its literal spelling without any link being involved: an 8.3
 * short name anywhere above the leaf (`RUNNER~1` for `runneradmin`, `PROGRA~1` for
 * `Program Files`) rewrites that one component in the resolved form. Comparing whole strings
 * called every such path a redirect, which refused a GitHub Actions temporary directory and
 * everything below it. Names have to agree level by level; a component that differs only as a
 * short spelling is the same component, and only a genuine rename is a redirect.
 */
export function sameEntry(literal, resolved, platform = process.platform) {
    const left = path.resolve(literal).split(path.sep), right = path.resolve(resolved).split(path.sep);
    if (left.length !== right.length)
        return false;
    const fold = (value) => (platform === 'win32' ? value.toLowerCase() : value);
    for (let index = 0; index < left.length; index += 1) {
        if (fold(left[index]) === fold(right[index]))
            continue;
        if (platform === 'win32' && (SHORT_NAME.test(left[index]) || SHORT_NAME.test(right[index])))
            continue;
        return false;
    }
    return true;
}
/**
 * How stale a cached anchor may be before it is resolved again.
 *
 * The anchors are the workspace root and the configured write roots: a handful of paths that
 * every file call re-resolves, and one `realpathSync` per call is the largest single syscall
 * the plugin still makes. Caching the resolution outright was wrong the moment a spelling could
 * gain a link mid-session: a workspace swapped for a junction kept resolving to its old target,
 * so the write fence compared against a path the disk no longer used and admitted a write that
 * landed somewhere else.
 *
 * The freshness probe is the object the spelling resolves to now: one `stat` (11 us measured
 * here) against a `realpathSync` (314 us). A filesystem that reports no file index cannot
 * answer that, so it falls back to the ancestor chain's link flags (119 us). Both are correct —
 * only the price differs — and neither can silently accept a stale anchor.
 */
const anchorCache = new Map();
const ANCHOR_CAP = 64;
/** The cheapest proof that `target` still resolves as it did: its file index, or its chain. */
function freshness(target) {
    try {
        const stat = fs.statSync(target, { bigint: true });
        // A zero index means this filesystem does not answer that question; use the chain.
        if (stat.ino !== 0n)
            return { kind: 'ino', value: `${stat.dev}:${stat.ino}` };
    }
    catch {
        // Missing or unreadable: nothing here is worth caching, so each call re-resolves.
        return undefined;
    }
    const parts = [];
    let current = path.resolve(target);
    for (;;) {
        try {
            const stat = fs.lstatSync(current);
            parts.push(`${stat.isSymbolicLink() ? 'L' : stat.isDirectory() ? 'D' : 'F'}${stat.size}`);
        }
        catch (error) {
            parts.push(`X:${error?.code ?? 'err'}`);
        }
        const parent = path.dirname(current);
        if (parent === current)
            break;
        current = parent;
    }
    return { kind: 'chain', value: parts.join('|') };
}
export function canonicalAnchor(root) {
    const key = String(root);
    const fresh = freshness(key);
    const hit = anchorCache.get(key);
    if (hit !== undefined && fresh !== undefined && hit.kind === fresh.kind && hit.value === fresh.value) {
        // Same reason as credential-policy: the cap evicts the oldest insertion, so a hit has to
        // move to the end or the busiest anchor is the first one dropped.
        anchorCache.delete(key);
        anchorCache.set(key, hit);
        return hit.anchor;
    }
    const resolved = resolveThroughExisting(root);
    if (fresh !== undefined) {
        if (anchorCache.size >= ANCHOR_CAP)
            anchorCache.delete(anchorCache.keys().next().value);
        anchorCache.set(key, { anchor: resolved, kind: fresh.kind, value: fresh.value });
    }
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
        if (!directory || !sameEntry(root, physical)) {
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
