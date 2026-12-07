/** Conservative cache lifecycle. All cooperating readers/writers hold the same lock.
 * Unknown/legacy users and orphaned leases are NOT proven idle by a successful rename or dead PID.
 * No automatic lock stealing: after a crash an operator must stop all shells before removing it.
 * This protects cooperating processes, not hostile same-user filesystem replacement races. */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { bashRuntimeFailure } from './bash-runtime-failure.js';
export const GENERATION_NAME = /^[a-f0-9]{24}$/;
export const RETIRED_NAME = /^[a-f0-9]{24}\.stale-[a-z0-9]+$/;
export const QUARANTINE_NAME = /^[a-f0-9]{24}\.bad-[a-z0-9]+$/;
const POLICY = '.ops-lifecycle.json';
const LEASES = '.ops-leases';
const token = randomUUID();
const held = new Set();
/** Check every existing component with lstat: includes Windows junctions, not just POSIX links. */
export function noLinks(target) {
    const resolved = path.resolve(target), root = path.parse(resolved).root;
    let current = root;
    for (const component of resolved.slice(root.length).split(path.sep).filter(Boolean)) {
        current = path.join(current, component);
        try {
            if (fs.lstatSync(current).isSymbolicLink())
                return false;
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return true;
            return false;
        }
    }
    return true;
}
export function assertNoLinks(target) {
    if (!noLinks(target))
        throw Error('Bash IPC refuses a symlink/junction cache or payload path: ' + target);
}
export function plainDirectory(target) {
    try {
        return noLinks(target) && fs.lstatSync(target).isDirectory();
    }
    catch {
        return false;
    }
}
/** Check the entire tree before recursive copy, verification or removal. Never traverse a link. */
export function plainTree(target) {
    if (!plainDirectory(target))
        return false;
    try {
        for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
            const child = path.join(target, entry.name), stat = fs.lstatSync(child);
            if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory()))
                return false;
            if (stat.isDirectory() && !plainTree(child))
                return false;
        }
        return true;
    }
    catch {
        return false;
    }
}
/** A blocking sleep, so the bounded wait does not turn the per-command path asynchronous. */
const sleepSync = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
/**
 * The recorded lock owner, and whether that process is still running.
 *
 * A live owner means another process is inside the lock right now — staging a fresh generation
 * takes seconds — so this is contention, not a crash. The two need different remedies: a retry
 * repairs contention once the owner finishes, while a lock left by a dead process needs an
 * operator. The probe is injectable so both answers are testable without a real second process.
 * @param lock - the lifecycle lock directory.
 * @param options.probe - liveness probe; throws when the process is gone.
 * @returns the recorded pid when it is usable, and whether the probe found it alive.
 */
export function lockOwnerState(lock, { probe = (pid) => { process.kill(pid, 0); } } = {}) {
    let pid;
    try {
        const parsed = JSON.parse(fs.readFileSync(path.join(lock, 'owner.json'), 'utf8'));
        if (typeof parsed === 'object' && parsed !== null && Number.isSafeInteger(parsed.pid) && parsed.pid > 0)
            pid = parsed.pid;
    }
    catch { /* a process that died before writing owner.json leaves no nameable owner */ }
    if (pid === undefined)
        return { alive: false };
    try {
        probe(pid);
        return { pid, alive: true };
    }
    catch (error) {
        // EPERM means the process exists under another account; only ESRCH proves it is gone.
        return { pid, alive: error?.code !== 'ESRCH' };
    }
}
/** How the lock records its owner. Injected so a test can refuse the write without mutating the global module. */
const recordOwner = (file, body) => {
    fs.writeFileSync(file, body, { flag: 'wx' });
};
export function withLifecycleLock(root, run, { attempts = 101, delayMs = 50, wait = sleepSync, writeOwner = recordOwner, } = {}) {
    assertNoLinks(root);
    fs.mkdirSync(root, { recursive: true });
    const lock = path.join(root, '.ops-lifecycle-lock');
    if (held.has(path.resolve(root)))
        return run();
    // Bounded wait, no lease expiry: a suspended process must never lose its lock.
    const rounds = Math.max(1, attempts);
    let acquired = false;
    for (let attempt = 0; attempt < rounds; attempt++) {
        try {
            fs.mkdirSync(lock);
            acquired = true;
            break;
        }
        catch (error) {
            if (error.code !== 'EEXIST')
                throw error;
            assertNoLinks(lock);
            if (attempt + 1 < rounds)
                wait(delayMs);
        }
    }
    if (!acquired) {
        // The lock is never stolen from an owner that may still be alive. Which of the two cases this
        // is decides the remedy: a live owner is staging a fresh generation (seconds, then a retry
        // succeeds), while a dead owner's lock needs an operator command. Reporting the first as the
        // second turned a transient wait into a permanent downgrade, because
        // `bash-lifecycle-lock-busy` is on the replacement layer's unrecoverable list (#962).
        const owner = lockOwnerState(lock);
        if (owner.alive)
            throw bashRuntimeFailure('bash-lifecycle-lock-contended', `a running process (pid ${owner.pid}) holds the bash runtime cache lifecycle lock at ${lock}; it is staging or verifying a private copy and had not released it yet; no command was executed`);
        throw bashRuntimeFailure('bash-lifecycle-lock-busy', `the bash runtime cache lifecycle lock at ${lock} is held or was left by an interrupted process${owner.pid === undefined ? '' : ` (recorded owner pid ${owner.pid}, no longer running)`}; no command was executed`);
    }
    const ownerFile = path.join(lock, 'owner.json');
    try {
        writeOwner(ownerFile, JSON.stringify({ pid: process.pid, token }) + '\n');
    }
    catch (error) {
        // A lock directory that cannot name its owner must not outlive the attempt that created it:
        // the next caller would spend the whole bounded wait on EEXIST and then report
        // `bash-lifecycle-lock-busy`, which the replacement layer treats as unrecoverable (#962) even
        // though nothing was ever staged. Release it here and report a stage a retry repairs.
        try {
            fs.rmdirSync(lock);
        }
        catch { /* best effort: the failure below still names the real cause */ }
        throw bashRuntimeFailure('bash-lifecycle-lock-unrecorded', `the bash runtime cache lifecycle lock at ${lock} was created but could not record its owner (${error?.code ?? error?.message ?? error}); this attempt released it again, so nothing is left holding the lock and a retry starts clean; no command was executed`, { cause: error });
    }
    held.add(path.resolve(root));
    try {
        return run();
    }
    finally {
        held.delete(path.resolve(root));
        fs.unlinkSync(ownerFile);
        fs.rmdirSync(lock);
    }
}
/** Explicit operator-only recovery, after stopping every host and confined descendant. */
export function recoverBashLifecycleLock(root, { confirmedStopped = false } = {}) {
    if (!confirmedStopped)
        throw Error('Stopping all hosts and confined shells must be confirmed');
    assertNoLinks(root);
    const lock = path.join(root, '.ops-lifecycle-lock');
    assertNoLinks(lock);
    const owner = path.join(lock, 'owner.json');
    assertNoLinks(owner);
    try {
        const pid = JSON.parse(fs.readFileSync(owner, 'utf8')).pid;
        if (!Number.isSafeInteger(pid) || pid < 1)
            throw Error('Invalid Bash IPC lifecycle lock owner; inspect manually');
        try {
            process.kill(pid, 0);
            throw Error('Bash IPC lifecycle lock owner is still alive');
        }
        catch (error) {
            if (error.code !== 'ESRCH')
                throw error;
        }
        fs.unlinkSync(owner);
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
    }
    try {
        fs.rmdirSync(lock);
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
    }
}
export function markManaged(directory) {
    fs.writeFileSync(path.join(directory, POLICY), JSON.stringify({ version: 1 }) + '\n', { flag: 'wx' });
}
/** Only new managed, never-leased trees are automatically idle. Leases intentionally persist:
 * killing/exiting a host does not prove its shell descendants have exited. Manual cleanup requires
 * stopping ALL confined shells. This fail-safe policy can exceed the usual two-generation bound. */
export function idleGeneration(directory) {
    if (!plainTree(directory))
        return false;
    try {
        if (JSON.parse(fs.readFileSync(path.join(directory, POLICY), 'utf8')).version !== 1)
            return false;
        return !fs.existsSync(path.join(directory, LEASES));
    }
    catch {
        return false;
    }
}
/** Offline assertions must not override contradictory evidence of a live lease owner. */
export function hasLiveLease(directory) {
    const leases = path.join(directory, LEASES);
    if (!fs.existsSync(leases))
        return false;
    if (!plainDirectory(leases))
        return true;
    try {
        for (const name of fs.readdirSync(leases)) {
            const file = path.join(leases, name);
            if (!noLinks(file))
                return true;
            const pid = JSON.parse(fs.readFileSync(file, 'utf8')).pid;
            if (!Number.isSafeInteger(pid) || pid < 1)
                return true;
            try {
                process.kill(pid, 0);
                return true;
            }
            catch (error) {
                if (error.code !== 'ESRCH')
                    return true;
            }
        }
        return false;
    }
    catch {
        return true;
    }
}
export function leaseGeneration(directory) {
    assertNoLinks(directory);
    const leases = path.join(directory, LEASES);
    assertNoLinks(leases);
    fs.mkdirSync(leases, { recursive: true });
    const lease = path.join(leases, process.pid + '-' + token + '.json');
    if (!fs.existsSync(lease))
        fs.writeFileSync(lease, JSON.stringify({ pid: process.pid, token }) + '\n', { flag: 'wx' });
}
