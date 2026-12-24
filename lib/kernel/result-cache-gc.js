/**
 * Bounded garbage collection for result-cache roots under the system temp directory.
 *
 * A session cache root is created eagerly on the first non-read-only call and named after a
 * one-way digest, so nothing can address it later. The native purge deliberately keeps the root,
 * its `s-<hash>/` directory and the stable lock inode, so even a successful session disposal
 * leaves directory entries behind. This module is the host-side sweep that reclaims them.
 *
 * It never takes the native cache lock and never runs a worker: it validates the directory
 * structure itself (name, no symlink, owner, private mode, whitelisted contents) and only then
 * removes whitelisted names, bottom-up with `rmdir` so a concurrent writer makes the removal
 * fail instead of losing data. Four protections bound what it may touch:
 *
 * 1. the live set of this process is excluded, and an owned-scope sweep only considers roots this
 *    process created;
 * 2. a root must be idle for `maxAgeMs` (owned roots skip the grace during shutdown);
 * 3. every entry must be a whitelisted name — one unknown name skips the whole root;
 * 4. one pass is bounded by a root count and a wall-clock budget; a root that cannot be removed is
 *    recorded and skipped rather than ending the pass, with a consecutive-failure cap so a
 *    systematic refusal (Windows EPERM on a handle someone still holds) stays bounded too.
 *
 * Two budgets exist. The default only reclaims roots that hold no snapshot data at all; a shard
 * that still holds its lock is reclaimed only when the caller asserts every writer is stopped
 * (`writersStopped`), because the lock is advisory: unlinking one that another process still holds
 * hands the same inode to a second holder and leaves the first writing into a directory that no
 * longer exists. `maxRoots`/`maxTotalBytes` are aggregate budgets over every
 * `dsh-ops-results-*` root and stay at 0 ("report only") until an operator opts in. The native
 * 100 MiB session quota is a per-nonce quota and is never used as a global budget here.
 *
 * @module dsh-ops/kernel/result-cache-gc
 */
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { cacheRootKey, completeCleanupRoot, listPendingCleanup, liveCleanupRoots, ownedCleanupRoots, } from './result-cleanup-registry.js';
/** The only directory name the collector may remove. */
const RESULT_CACHE_ROOT_NAME = /^dsh-ops-results-[0-9a-f]{64}$/;
/** One session scope directory inside a root: `s-<sha256(scope)>`. */
const SHARD_NAME = /^s-[0-9a-f]{64}$/;
/**
 * A Windows sandbox grant directory. Every session gets its own `<temp>/dsh-nXXXXX`, and the cache
 * lives inside it as `s-<nonce>`: one level deeper than the configured directory, which is why the
 * collector used to report zero roots while the data sat right there.
 * `dsh-niubash-*` is a different component's directory and must not match.
 */
const GRANT_DIR_NAME = /^dsh-n[A-Za-z0-9]{5,8}$/;
/** Snapshot or staging name written by the native cache: `<uuid>.json` / `<uuid>.tmp`. */
const SNAPSHOT_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:json|tmp)$/;
const LOCK_NAME = 'lock';
const DEFAULT_MAX_ROOTS_PER_TICK = 512;
const DEFAULT_MAX_DURATION_MS = 2000;
const MAX_REPORTED_ROOTS = 512;
/** Consecutive failed removals that end a pass; one stuck root must not do that. */
const MAX_CONSECUTIVE_FAILURES = 8;
let configured;
let configuredDir;
let startupDelayMs = 3000;
let startupTimer;
/**
 * Install the validated budget the result lifecycle should sweep with. An undefined budget
 * disables sweeping, which is what a row without the section, or a test, wants.
 * @param budget - the validated retention budget.
 * @param options - startup delay override, used by tests.
 */
export function configureResultCacheGc(budget, options = {}) {
    configured = budget === undefined ? undefined : { ...budget };
    configuredDir = options.dir;
    startupDelayMs = options.startupDelayMs ?? 3000;
}
/**
 * Schedule the start-up sweep. It is deferred and unref'd so plugin start is never delayed by
 * scanning the temp directory, and one schedule per process is enough.
 * @param delayMs - override the configured delay.
 * @returns nothing; failures are the collector's own report, never a startup error.
 */
export function scheduleStartupResultCacheGc(delayMs = startupDelayMs) {
    if (configured === undefined || configured.sweepEnabled !== true || startupTimer !== undefined)
        return;
    const budget = { ...configured }, dir = configuredDir;
    startupTimer = setTimeout(() => {
        startupTimer = undefined;
        try {
            runResultCacheGc({ budget, dir, scope: 'all', apply: true });
        }
        catch { /* best effort by design */ }
    }, Math.max(0, delayMs));
    startupTimer.unref?.();
}
/** Run the configured sweep now; undefined when no budget is configured. */
export function runConfiguredResultCacheGc(scope) {
    if (configured === undefined)
        return undefined;
    return runResultCacheGc({ budget: configured, dir: configuredDir, scope, apply: true });
}
function errorText(error) {
    return String(error !== null && typeof error === 'object' && 'message' in error ? error.message ?? error : error);
}
function unknownInspection(name, root, reason, mtimeMs = 0, now = Date.now()) {
    return { name, root, state: 'unknown', bytes: 0, files: 0, ageMs: Math.max(0, now - mtimeMs), mtimeMs, shards: [], reason };
}
/**
 * Private, current-user-owned directory or file — the same rule the native cache enforces, on the
 * platforms where that rule is expressible.
 *
 * Windows is the exception: NTFS has no POSIX permission bits, and `lstat` reports the fixed
 * `0o666`/`0o777` image of that, so `mode & 0o077` is never zero and every root looked foreign.
 * Access there is governed by ACLs the owner inherits, not by these three bits, so the mode and
 * uid tests are skipped and the symlink rejection — the part that still means something — stays.
 * @param info - an `lstat` result.
 * @param options - platform and uid, injected so both branches are testable on one host.
 * @returns whether this entry may be treated as this user's private file.
 */
export function privateOwner(info, options = {}) {
    if (info.isSymbolicLink())
        return false;
    const platform = options.platform ?? process.platform;
    if (platform === 'win32')
        return true;
    if ((info.mode & 0o077) !== 0)
        return false;
    const uid = options.uid === undefined && typeof process.getuid === 'function' ? process.getuid() : options.uid;
    return uid === undefined || info.uid === uid;
}
function inspectFile(parent, name) {
    try {
        const info = fs.lstatSync(path.join(parent, name));
        if (!info.isFile() || !privateOwner(info) || info.nlink !== 1)
            return undefined;
        return { bytes: info.size };
    }
    catch {
        return undefined;
    }
}
/** Validate one root's complete structure; any unknown entry turns the whole root into 'unknown'. */
function inspectRoot(dir, name, now) {
    const root = path.join(dir, name);
    let rootInfo;
    try {
        rootInfo = fs.lstatSync(root);
    }
    catch (error) {
        return unknownInspection(name, root, 'unreadable', 0, now);
    }
    const mtimeMs = rootInfo.mtimeMs;
    if (!rootInfo.isDirectory())
        return unknownInspection(name, root, 'not-a-directory', mtimeMs, now);
    if (!privateOwner(rootInfo))
        return unknownInspection(name, root, 'foreign-owner', mtimeMs, now);
    let entries;
    try {
        entries = fs.readdirSync(root, { withFileTypes: true });
    }
    catch {
        return unknownInspection(name, root, 'unreadable', mtimeMs, now);
    }
    const shards = [];
    let bytes = 0, files = 0;
    for (const entry of entries) {
        if (!SHARD_NAME.test(entry.name))
            return unknownInspection(name, root, 'unknown-entry', mtimeMs, now);
        const shardRoot = path.join(root, entry.name);
        let shardInfo;
        try {
            shardInfo = fs.lstatSync(shardRoot);
        }
        catch {
            return unknownInspection(name, root, 'unreadable', mtimeMs, now);
        }
        if (!shardInfo.isDirectory() || !privateOwner(shardInfo))
            return unknownInspection(name, root, 'foreign-shard', mtimeMs, now);
        let children;
        try {
            children = fs.readdirSync(shardRoot, { withFileTypes: true });
        }
        catch {
            return unknownInspection(name, root, 'unreadable', mtimeMs, now);
        }
        const snapshotNames = [];
        for (const child of children) {
            if (child.name !== LOCK_NAME && !SNAPSHOT_NAME.test(child.name))
                return unknownInspection(name, root, 'unknown-entry', mtimeMs, now);
            const checked = inspectFile(shardRoot, child.name);
            if (checked === undefined)
                return unknownInspection(name, root, 'unknown-entry', mtimeMs, now);
            files += 1;
            bytes += checked.bytes;
            if (child.name !== LOCK_NAME)
                snapshotNames.push(child.name);
        }
        shards.push({ name: entry.name, files: snapshotNames });
    }
    const state = shards.length === 0 ? 'empty'
        : shards.every(shard => shard.files.length === 0) ? 'lock-only' : 'data';
    return { name, root, state, bytes, files, ageMs: Math.max(0, now - mtimeMs), mtimeMs, shards };
}
/**
 * Inspect one Windows-style root: the sandbox temp grant keeps each session's cache flat.
 *
 * POSIX roots are `dsh-ops-results-<key>/s-<shard>/…`; the Windows ACL grant hands the worker one
 * private directory per session instead, so its snapshots and lock sit directly inside
 * `s-<nonce>` and there is no shard level to walk. The structure rules are the same, which is why
 * this reports through the same fields as `inspectRoot`.
 */
function inspectFlatRoot(dir, name, now) {
    const root = path.join(dir, name);
    let rootInfo;
    try {
        rootInfo = fs.lstatSync(root);
    }
    catch (error) {
        return unknownInspection(name, root, 'unreadable', 0, now);
    }
    const mtimeMs = rootInfo.mtimeMs;
    if (!rootInfo.isDirectory())
        return unknownInspection(name, root, 'not-a-directory', mtimeMs, now);
    if (!privateOwner(rootInfo))
        return unknownInspection(name, root, 'foreign-owner', mtimeMs, now);
    let entries;
    try {
        entries = fs.readdirSync(root, { withFileTypes: true });
    }
    catch {
        return unknownInspection(name, root, 'unreadable', mtimeMs, now);
    }
    let bytes = 0, files = 0;
    const snapshots = [];
    for (const entry of entries) {
        if (entry.name !== LOCK_NAME && !SNAPSHOT_NAME.test(entry.name))
            return unknownInspection(name, root, 'unknown-entry', mtimeMs, now);
        const checked = inspectFile(root, entry.name);
        if (checked === undefined)
            return unknownInspection(name, root, 'unknown-entry', mtimeMs, now);
        files += 1;
        bytes += checked.bytes;
        if (entry.name !== LOCK_NAME)
            snapshots.push(entry.name);
    }
    const state = snapshots.length > 0 ? 'data' : entries.length === 0 ? 'empty' : 'lock-only';
    return { name, root, state, bytes, files, ageMs: Math.max(0, now - mtimeMs), mtimeMs, shards: [], snapshots, flat: true };
}
/**
 * Remove only the names the inspection validated: snapshots, then the lock, then the directories.
 * `rmdir` needs an empty directory, so the lock cannot stay behind — which is exactly why a
 * lock-only root requires the caller's `writersStopped` assertion before it gets here.
 */
function removeInspectedRoot(inspection) {
    if (inspection.flat === true) {
        for (const name of inspection.snapshots)
            fs.unlinkSync(path.join(inspection.root, name));
        try {
            fs.unlinkSync(path.join(inspection.root, LOCK_NAME));
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
        }
        fs.rmdirSync(inspection.root);
        return;
    }
    for (const shard of inspection.shards) {
        const shardRoot = path.join(inspection.root, shard.name);
        if (shard.files.length > 0)
            for (const name of shard.files)
                fs.unlinkSync(path.join(shardRoot, name));
        try {
            fs.unlinkSync(path.join(shardRoot, LOCK_NAME));
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
        }
        fs.rmdirSync(shardRoot);
    }
    fs.rmdirSync(inspection.root);
}
function defaultDir() {
    try {
        return fs.realpathSync(tmpdir());
    }
    catch {
        return tmpdir();
    }
}
/**
 * Decide one inspected root's fate. Pure, and exported, because the whole policy lives in its
 * inputs: the age grace, whether the root is owned by this process, the caller's `writersStopped`
 * assertion, and the aggregate budget verdict.
 * @param inspection - one root from `inspectRoot`.
 * @param policy - grace, scopeOwned, writersStopped and overBudget.
 * @returns whether the root may be removed, and why not when it may not.
 */
export function reclaimDecision(inspection, policy) {
    const grace = policy.grace, scopeOwned = policy.scopeOwned === true;
    const overBudget = policy.overBudget === true, writersStopped = policy.writersStopped === true;
    if (inspection.state === 'unknown')
        return { reclaimable: false };
    if (inspection.state === 'live')
        return { reclaimable: false, reason: 'live-in-this-process' };
    if (inspection.state === 'data')
        return { reclaimable: false, reason: overBudget ? 'blocked-over-budget'
                : inspection.ageMs < grace ? 'within-age-grace' : 'blocked-awaiting-authorized-purge' };
    // Empty and lock-only roots are both structural leftovers, but only the empty one holds no
    // lock. `removeInspectedRoot` has to unlink a lock before it can rmdir, and an advisory lock
    // says nothing about whether its holder is alive, so a lock-only root is reclaimed only when
    // the caller asserts every writer is stopped.
    if (inspection.state === 'lock-only' && !writersStopped)
        return { reclaimable: false, reason: 'lock-holder-may-still-be-live' };
    if (!scopeOwned && inspection.ageMs < grace)
        return { reclaimable: false, reason: 'within-age-grace' };
    return { reclaimable: true };
}

/**
 * Remove the selected roots, one at a time.
 *
 * Each root is its own attempt. A root that cannot be removed — `rmdir` answering ENOTEMPTY
 * because a writer just added a file, or Windows answering EPERM because a handle is still open —
 * is recorded and the pass moves on: abandoning the remaining candidates turned one stuck root
 * into "nothing else was reclaimed this tick", and the next tick started at the same place, so the
 * sweep could make no progress at all (L27). The cap on CONSECUTIVE failures is what keeps that
 * change from turning a systematic refusal into an unbounded scan; a success resets it.
 * @param selected - the roots the policy marked reclaimable, in scan order.
 * @param options - the remover, the completer, the bounds, and the clock.
 * @returns what happened, ready to merge into the pass report.
 */
export function reclaimSelected(selected, options) {
    const outcome = { removed: 0, removedBytes: 0, recordsDropped: 0, errors: [], failed: 0, stoppedBy: undefined };
    let consecutive = 0;
    for (const inspection of selected) {
        if (outcome.removed >= options.maxRoots) {
            outcome.stoppedBy = 'max-roots';
            break;
        }
        if (options.now() - options.started > options.maxDurationMs) {
            outcome.stoppedBy = 'max-duration';
            break;
        }
        try {
            options.remove(inspection);
            // The completer answers whether the ledger record is really gone. A record that outlives
            // its root keeps `pending` nonzero, so counting it as settled would make the count lie.
            if (options.complete(inspection.root) === true)
                outcome.recordsDropped += 1;
            else if (outcome.errors.length < MAX_REPORTED_ROOTS)
                outcome.errors.push(`${inspection.name}: the ledger record could not be removed`);
            outcome.removed += 1;
            outcome.removedBytes += inspection.bytes;
            consecutive = 0;
        }
        catch (error) {
            outcome.failed += 1;
            consecutive += 1;
            if (outcome.errors.length < MAX_REPORTED_ROOTS)
                outcome.errors.push(`${inspection.name}: ${errorText(error)}`);
            if (consecutive >= MAX_CONSECUTIVE_FAILURES) {
                outcome.stoppedBy = 'consecutive-failures';
                break;
            }
        }
    }
    return outcome;
}
/**
 * Scan, plan and (optionally) apply one bounded collection pass.
 * @param options - budget, scope, bounds, and the `writersStopped` assertion that gates lock-only roots.
 * @returns the bounded report; never throws for a root it cannot inspect.
 */
/**
 * Drop ledger records whose root was never a result-cache root.
 *
 * These are bookkeeping only: an older build registered the sandbox's granted `--temp` directory,
 * so the record can never be swept by this collector (its name is not a cache root) and can never
 * be purged either (the session that owned it is gone). Dropping the record deletes nothing on
 * disk; it only stops the ledger from carrying an obligation nobody can discharge. Records younger
 * than `olderThanMs` are kept, so a running session's own grant is never forgotten.
 * @param options - age floor and clock, for tests.
 * @returns counts of what was forgotten and what was left alone.
 */
export function forgetLegacyCleanupRoots({ olderThanMs = 24 * 60 * 60 * 1000, now = Date.now() } = {}) {
    const cutoff = now - Math.max(0, olderThanMs);
    const report = { inspected: 0, forgotten: 0, kept: 0, failed: 0 };
    for (const record of listPendingCleanup()) {
        report.inspected += 1;
        if (pendingRecordState(record) !== 'foreign' || (record.createdAt ?? 0) > cutoff) {
            report.kept += 1;
            continue;
        }
        if (completeCleanupRoot(record.root))
            report.forgotten += 1;
        else
            report.failed += 1;
    }
    return report;
}
/**
 * What one pending record still owes.
 *
 * `completeCleanupRoot` used to run only for a record whose root was *gone*, which left a second
 * shape stuck forever: a cleanup that removed the data but not the directory (or a record written
 * by a build that named its temporary directory differently from the current
 * `dsh-ops-results-<digest>` scheme) matched neither the sweep nor the "gone" test, so `pending`
 * stayed a nonzero number that no command could clear. An empty root owes nothing either: the data
 * is gone and only the directory entry is left.
 * @param record - one pending record from the ledger.
 * @param live - roots this process is still using; never settled.
 * A record whose root is not a `dsh-ops-results-<digest>` directory is `foreign`: the Windows
 * sandbox hands the worker whatever `--temp` directory it granted, and an older build registered
 * those as cache roots. This pass may drop such a record, but it must never touch the directory -
 * the files inside belong to whoever created the grant, not to the result cache.
 * @returns 'gone' | 'empty' | 'owe' | 'live' | 'foreign' | 'unreadable'.
 */
export function pendingRecordState(record, live = liveCleanupRoots()) {
    const key = cacheRootKey(record.root);
    if (key !== '' && live.has(key))
        return 'live';
    let stats;
    try {
        stats = fs.lstatSync(record.root);
    }
    catch (error) {
        return error?.code === 'ENOENT' ? 'gone' : 'unreadable';
    }
    if (!stats.isDirectory())
        return 'unreadable';
    const base = path.basename(record.root);
    if (!RESULT_CACHE_ROOT_NAME.test(base) && !SHARD_NAME.test(base))
        return 'foreign';
    try {
        return fs.readdirSync(record.root).length === 0 ? 'empty' : 'owe';
    }
    catch {
        return 'unreadable';
    }
}
/**
 * Run one bounded collection pass.
 *
 * @param options - budget, scope, bounds, and the `writersStopped` assertion that gates lock-only roots.
 * @returns the bounded report; never throws for a root it cannot inspect.
 */
/**
 * Cache roots that sit one level down, inside a Windows sandbox grant directory.
 * The configured directory is `<temp>`; the grant is `<temp>/dsh-nXXXXX`; the cache is the
 * `s-<nonce>` directory inside the grant. Only the last one holds snapshots.
 */
function grantRoots(dir) {
    if (process.platform !== 'win32')
        return [];
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    }
    catch {
        return [];
    }
    const roots = [];
    for (const entry of entries) {
        if (!entry.isDirectory() || !GRANT_DIR_NAME.test(entry.name))
            continue;
        const parent = path.join(dir, entry.name);
        let children;
        try {
            children = fs.readdirSync(parent, { withFileTypes: true });
        }
        catch {
            continue;
        }
        for (const child of children)
            if (child.isDirectory() && SHARD_NAME.test(child.name))
                roots.push({ parent, name: child.name });
    }
    return roots;
}

export function runResultCacheGc(options) {
    const now = options.now ?? Date.now();
    const dir = path.resolve(options.dir ?? defaultDir());
    const scope = options.scope ?? 'all';
    const apply = options.apply === true;
    const sweepEnabled = options.budget.sweepEnabled === true;
    const started = Date.now();
    // Both sets are recorded under the canonical key, so a live root is recognized no matter which
    // spelling the sandbox grant, the configuration or `tmpdir()` handed each side (F216).
    const live = liveCleanupRoots(), owned = ownedCleanupRoots();
    const keyOf = new WeakMap();
    const pending = listPendingCleanup();
    const pendingRoots = new Set(pending.map(record => record.root));
    const report = {
        dir, scanned: 0, roots: 0, totalBytes: 0, pending: pending.length, settled: 0, legacy: 0, reclaimable: 0, reclaimableBytes: 0,
        planned: 0, overBudget: false, applied: apply && sweepEnabled, removed: 0, removedBytes: 0, retained: 0, durationMs: 0,
        states: { empty: 0, 'lock-only': 0, data: 0, live: 0, unknown: 0 }, errors: [], failed: 0, details: [],
    };
    let names;
    try {
        names = fs.readdirSync(dir);
    }
    catch (error) {
        report.errors.push(`${dir}: ${errorText(error)}`);
        return report;
    }
    const inspected = [];
    // Two layouts, one report: `dsh-ops-results-<key>` from the POSIX cache, and the Windows
    // sandbox grant's `s-<nonce>`, which holds one session's snapshots without a shard level.
    // That second one sits one directory deeper, so both levels are collected before the walk.
    const candidates = [];
    for (const name of names) {
        const flat = SHARD_NAME.test(name);
        if (!flat && !RESULT_CACHE_ROOT_NAME.test(name))
            continue;
        candidates.push({ parent: dir, name, flat });
    }
    for (const nested of grantRoots(dir))
        candidates.push({ parent: nested.parent, name: nested.name, flat: true });
    for (const candidate of candidates) {
        if (scope === 'owned' && !owned.has(cacheRootKey(path.join(candidate.parent, candidate.name))))
            continue;
        report.scanned += 1;
        const inspection = candidate.flat
            ? inspectFlatRoot(candidate.parent, candidate.name, now)
            : inspectRoot(candidate.parent, candidate.name, now);
        const key = cacheRootKey(inspection.root);
        keyOf.set(inspection, key);
        if (live.has(key))
            inspection.state = 'live';
        inspected.push(inspection);
        report.states[inspection.state] += 1;
        if (inspection.state !== 'unknown' && inspection.state !== 'live') {
            report.roots += 1;
            report.totalBytes += inspection.bytes;
        }
    }
    // A pending record owns a directory that no longer holds data once its root is gone or empty.
    // Records written under the previous temporary-directory naming (`dsh-XXXXXX`) never appear in
    // the walk below, so without this they were permanent: `pending` could only grow.
    const complete = options.complete ?? completeCleanupRoot;
    for (const record of pending) {
        const state = pendingRecordState(record, live);
        if (state === 'foreign') {
            // Counted, never swept and never dropped here: the directory holds another component's
            // files, so removing the record would hide a directory nobody can address afterwards.
            report.legacy += 1;
            continue;
        }
        if (state === 'gone') {
            if (complete(record.root))
                report.settled += 1;
            else
                report.errors.push(`${record.root}: the ledger record could not be removed`);
            continue;
        }
        if (state !== 'empty')
            continue;
        let emptied = false;
        try {
            fs.rmdirSync(record.root);
            emptied = true;
        }
        catch {
            // A directory another process created or still lists stays where it is; the record is
            // dropped only when the entry itself is gone, so the next pass can try again.
            emptied = !fs.existsSync(record.root);
        }
        if (!emptied)
            continue;
        if (complete(record.root))
            report.settled += 1;
        else
            report.errors.push(`${record.root}: the ledger record could not be removed`);
    }
    const budget = options.budget, grace = Math.max(0, budget.maxAgeMs);
    const overBudget = (budget.maxRoots > 0 && report.roots > budget.maxRoots)
        || (budget.maxTotalBytes > 0 && report.totalBytes > budget.maxTotalBytes);
    report.overBudget = overBudget;
    const decisionFor = (inspection) => reclaimDecision(inspection, {
        grace, overBudget, writersStopped: options.writersStopped === true,
        scopeOwned: scope === 'owned' && owned.has(keyOf.get(inspection) ?? cacheRootKey(inspection.root)),
    });
    // A root that still holds a snapshot is reclaimed by the authorized session purge (or its
    // deferred retry), never by this host-side sweep: the aggregate budgets only classify such a
    // root as blocked so an operator can see it. They never turn another session's data into a
    // deletion candidate.
    // The pending loop above can already have removed an empty root and dropped its record; the
    // inspection taken before that loop still says `empty`, which is reclaimable. Selecting it again
    // reported ENOENT as a failure on the very pass that succeeded, so a root that no longer exists
    // is never a candidate.
    const selected = inspected.filter(inspection => decisionFor(inspection).reclaimable && fs.existsSync(inspection.root));
    report.reclaimable = selected.length;
    report.reclaimableBytes = selected.reduce((sum, inspection) => sum + inspection.bytes, 0);
    report.planned = selected.length;
    for (const inspection of inspected) {
        const decision = decisionFor(inspection);
        const entry = {
            name: inspection.name, state: inspection.state, bytes: inspection.bytes, files: inspection.files,
            ageMs: inspection.ageMs, pending: pendingRoots.has(inspection.root), reclaimable: decision.reclaimable,
        };
        if (inspection.reason !== undefined)
            entry.reason = inspection.reason;
        else if (decision.reason !== undefined)
            entry.reason = decision.reason;
        if (report.details.length < MAX_REPORTED_ROOTS)
            report.details.push(entry);
    }
    const maxRoots = Math.max(1, options.maxRootsPerTick ?? DEFAULT_MAX_ROOTS_PER_TICK);
    const maxDuration = Math.max(1, options.maxDurationMs ?? DEFAULT_MAX_DURATION_MS);
    if (apply && sweepEnabled) {
        const outcome = reclaimSelected(selected, {
            remove: options.remove ?? removeInspectedRoot,
            complete: complete,
            maxRoots, maxDurationMs: maxDuration, started, now: () => Date.now(),
        });
        report.removed = outcome.removed;
        report.removedBytes = outcome.removedBytes;
        // Additive, not a replacement: the pending loop above may already have pushed a refusal,
        // and assigning here dropped that message on exactly the passes that do real work.
        report.errors.push(...outcome.errors);
        report.failed = outcome.failed;
        report.settled += outcome.recordsDropped;
        if (outcome.stoppedBy !== undefined)
            report.stoppedBy = outcome.stoppedBy;
    }
    report.pending = pending.length - report.settled;
    report.retained = inspected.length - report.removed;
    report.durationMs = Date.now() - started;
    return report;
}
