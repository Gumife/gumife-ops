/**
 * Offline inspection and reclamation of the temporary resources OPS itself can
 * reproduce: kept provision downloads, Niubash staging siblings, quarantined
 * Bash IPC generations, an interrupted audit-store writer, and per-call Niubash
 * execution trees and obsolete prepared versions.
 *
 * Every item carries an ownership evidence string: a record, verified payload
 * members, or a prepared-cache directory in its reserved namespace. Legacy
 * execution trees are touched only after explicit offline confirmation,
 * including clones interrupted before their receipt.
 *
 * @module dsh-ops/cli/cache-reclaim
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bashIpcInventory, currentBashIpcIdentity, reclaimBashGenerations } from '../bash-ipc.js';
import { QUARANTINE_RETAIN } from '../bash-ipc.js';
import { hasLiveLease, plainTree } from '../bash-ipc-lifecycle.js';
import { dshHome, PACKAGE_ROOT } from '../paths.js';
import { spawnSync } from 'node:child_process';
import { errorMessage } from '../shells/types.js';
import { reclaimNiubashSiblings, verifyNiubashTree, niubashFileHash, NIUBASH_EXECUTION_DIRECTORIES, NIUBASH_HOME_PATH, NIUBASH_PACKAGE_PATH, NIUBASH_PIN, NIUBASH_RECEIPT } from './niubash-payload.js';
import { NIUBASH_PREPARED_VERSION } from './niubash-payload.js';
import { preparedNiubashEntries, retirePreparedNiubash } from '../niubash/prepared-cache.js';
import { NIUBASH_FACES, NIUBASH_WINUXCMD, niubashFacePath } from '../niubash/faces.js';
import { planPendingSweep, sweepPendingScratch } from './pending-scratch.js';
import { SPILL_DIR_PREFIX } from '../session-temp.js';
/** Every kind, in report order. */
export const CACHE_KINDS = Object.freeze([
    'pending-scratch', 'niubash-sibling', 'ipc-quarantine', 'ipc-generation', 'audit-tmp', 'exec-tree', 'spill-result',
]);
/**
 * How old a result spill has to be before this command will remove it.
 *
 * A receipt can still name a `spillPath` for as long as its conversation lives, and nothing in
 * the file says which conversation wrote it. Seven days is longer than any session that is
 * still being resumed in practice, and it is the operator's explicit command that decides the
 * moment, never an automatic pass.
 */
export const SPILL_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/** The audit-store writer temporary this command may reclaim: "<id>.<uuid>.tmp". */
export const AUDIT_TMP_NAME = /^(?:j|r)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/u;
/**
 * The aside a failed reclaim leaves behind: "<tmp>.reclaim-<base36>". It is still an audit
 * temporary this command owns, so the next run has to recognize it again.
 */
export const AUDIT_ASIDE_NAME = new RegExp(AUDIT_TMP_NAME.source.replace(/\.tmp\$/u, '.tmp\\.reclaim-[a-z0-9]+$'), 'u');
/** A refusal that must end the command with exit code 2, not a partial deletion. */
class CacheSafetyError extends Error {
}
/** The canonical form of one path, or the input when it cannot be resolved. */
function canonical(target) {
    try {
        return fs.realpathSync.native(target);
    }
    catch {
        return target;
    }
}
/** A plain directory, never a link. */
function plainDirectory(target) {
    try {
        const stat = fs.lstatSync(target);
        return stat.isDirectory() && !stat.isSymbolicLink();
    }
    catch {
        return false;
    }
}
/** Bytes and files below one tree, without following links. */
function treeUsage(directory) {
    let bytes = 0;
    let files = 0;
    const walk = (current) => {
        let entries;
        try {
            entries = fs.readdirSync(current, { withFileTypes: true });
        }
        catch {
            return;
        }
        for (const entry of entries) {
            const file = path.join(current, entry.name);
            let stat;
            try {
                stat = fs.lstatSync(file);
            }
            catch {
                continue;
            }
            if (stat.isSymbolicLink())
                continue;
            if (entry.isDirectory())
                walk(file);
            else {
                bytes += stat.size;
                files += 1;
            }
        }
    };
    walk(directory);
    return { bytes, files };
}
/** The fixed Niubash target under one home. */
function niubashTarget(home) {
    return path.join(home, NIUBASH_HOME_PATH);
}
/** Every staged or previous Niubash sibling beside the fixed target. */
function niubashSiblings(home) {
    const target = niubashTarget(home);
    const parent = path.dirname(target);
    const base = path.basename(target);
    let entries;
    try {
        entries = fs.readdirSync(parent, { withFileTypes: true });
    }
    catch {
        return [];
    }
    return entries
        .filter((entry) => entry.name.startsWith(base + '.stage-') || entry.name.startsWith(base + '.previous-'))
        .map((entry) => path.join(parent, entry.name));
}
/** Whether one Niubash sibling is a complete tree this command may reuse or delete. */
function niubashSiblingComplete(sibling) {
    try {
        verifyNiubashTree(sibling);
        return true;
    }
    catch {
        return false;
    }
}
/** The report kind and the retained-because reason for each IPC directory the sweep considers. */
const IPC_KIND = { quarantine: 'ipc-quarantine', generation: 'ipc-generation', retired: 'ipc-generation', staging: 'ipc-generation' };
const IPC_DETAIL = {
    quarantine: 'retained beside the current generation',
    generation: 'a newer generation is retained for the previous deployment',
    retired: 'an interrupted sweep left this behind',
    staging: 'an interrupted staging copy younger than its TTL',
};
/**
 * A dry run of the IPC sweep, for the preview to read.
 *
 * The sweep retains by position in its own sorted list per family and reclaims the rest, so any
 * second opinion about which copy survives can disagree with it. This one call is that opinion.
 * @param inventory - the IPC root `bashIpcInventory` just read.
 * @returns the names the sweep would remove and their bytes; empty when it cannot be planned.
 */
export function ipcPlan(inventory) {
    try {
        return reclaimBashGenerations(inventory.root, currentBashIpcIdentity(undefined) ?? '', {
            dryRun: true, confirmedStopped: true, retainQuarantine: QUARANTINE_RETAIN, log: () => { },
        });
    }
    catch {
        return { removed: [], kept: [], bytes: 0 };
    }
}
/**
 * One row per Bash IPC directory the sweep considers: quarantined copies, older generations,
 * trees a previous sweep renamed, and interrupted staging copies.
 *
 * Generations used to be absent from the report while the apply run removed them, so a command
 * could free hundreds of megabytes and print that nothing had changed. Both families now read the
 * same plan, which is also the rule the apply run follows.
 * @param inventory - the IPC root read by `bashIpcInventory`.
 * @param plan - `ipcPlan(inventory)`.
 * @returns the rows, in the order the inventory listed them.
 */
export function ipcRows(inventory, plan) {
    const removed = new Set(plan.removed ?? []);
    const items = [];
    for (const entry of inventory.entries) {
        const kind = IPC_KIND[entry.kind];
        if (kind === undefined)
            continue;
        const target = path.join(inventory.root, entry.name);
        const plain = plainTree(target);
        const reclaimable = plain && entry.current !== true && removed.has(entry.name);
        items.push({
            kind, path: target, bytes: entry.bytes, files: entry.files, evidence: kind,
            decision: !plain ? 'unverified' : reclaimable ? 'reclaimable' : 'kept',
            ...(!plain ? { detail: 'not a plain directory' }
                : reclaimable ? {}
                    : { detail: entry.kind === 'quarantine' && hasLiveLease(target) ? 'a live lease still names this copy' : IPC_DETAIL[entry.kind] }),
        });
    }
    return items;
}
/** Why a run that asked for only one of the two IPC families changed neither. */
export const IPC_TOGETHER = 'the IPC sweep retains and reclaims quarantined copies and older generations together; ask for both ipc kinds to reclaim either';
/** Audit-store writer temporaries below one explicitly named root. */
function auditItems(root) {
    const store = path.join(root, '.dsh-ops');
    let entries;
    try {
        entries = fs.readdirSync(store, { withFileTypes: true });
    }
    catch {
        return [];
    }
    const items = [];
    for (const entry of entries) {
        // An earlier run may have renamed one of these aside and then failed to delete it; that
        // aside is the same file under a longer name, and skipping it strands it forever.
        const aside = AUDIT_ASIDE_NAME.test(entry.name);
        if (!aside && !AUDIT_TMP_NAME.test(entry.name))
            continue;
        const target = path.join(store, entry.name);
        let stat;
        try {
            stat = fs.lstatSync(target);
        }
        catch {
            continue;
        }
        if (!stat.isFile() || stat.isSymbolicLink())
            continue;
        items.push({ kind: 'audit-tmp', path: target, bytes: stat.size, files: 1, evidence: 'audit-namespace', decision: 'reclaimable',
            ...(aside ? { aside: true } : {}) });
    }
    return items;
}
/** Result spill files below the temp root, decided by age. */
function spillItems(tempRoot, now) {
    let entries;
    try {
        entries = fs.readdirSync(tempRoot, { withFileTypes: true });
    }
    catch {
        return [];
    }
    const directoryName = new RegExp('^' + SPILL_DIR_PREFIX + '[a-f0-9]{16}$', 'u');
    const fileName = /^spill-[a-f0-9]{12}\.json$/u;
    const items = [];
    for (const entry of entries) {
        if (!entry.isDirectory() || entry.isSymbolicLink() || !directoryName.test(entry.name))
            continue;
        const directory = path.join(tempRoot, entry.name);
        let files;
        try {
            files = fs.readdirSync(directory, { withFileTypes: true });
        }
        catch {
            continue;
        }
        for (const file of files) {
            if (!file.isFile() || !fileName.test(file.name))
                continue;
            const target = path.join(directory, file.name);
            let stat;
            try {
                stat = fs.lstatSync(target);
            }
            catch {
                continue;
            }
            if (!stat.isFile() || stat.isSymbolicLink())
                continue;
            const age = now - stat.mtimeMs;
            const expired = age >= SPILL_RETENTION_MS;
            items.push({ kind: 'spill-result', path: target, bytes: stat.size, files: 1, evidence: 'result-spill',
                decision: expired ? 'reclaimable' : 'kept',
                ...(expired ? {} : { detail: 'younger than the spill retention age' }) });
        }
    }
    return items;
}
/** Legacy cleanup accepts incomplete clones, but every payload member must match the frozen bytes. */
function verifyExecutionTreeForReclaim(target) {
    const executable = NIUBASH_WINUXCMD;
    const sizes = NIUBASH_PIN.sizes;
    const allowedDirectories = new Set([...NIUBASH_PIN.directories, ...NIUBASH_EXECUTION_DIRECTORIES]);
    const derived = new Set(NIUBASH_FACES.map(niubashFacePath));
    const walk = (relative) => {
        for (const entry of fs.readdirSync(path.join(target, relative), { withFileTypes: true })) {
            const name = relative === '' ? entry.name : `${relative}/${entry.name}`;
            const file = path.join(target, name);
            const stat = fs.lstatSync(file);
            if (stat.isSymbolicLink())
                throw new Error(`Unsafe execution tree member: ${name}`);
            if (stat.isDirectory()) {
                if (!allowedDirectories.has(name))
                    throw new Error(`Unknown execution tree directory: ${name}`);
                walk(name);
                continue;
            }
            if (!stat.isFile())
                throw new Error(`Unsafe execution tree member: ${name}`);
            if (name === 'execution-provenance.json' || name === NIUBASH_RECEIPT)
                continue;
            const source = Object.hasOwn(NIUBASH_PIN.files, name) ? name : derived.has(name) ? executable : undefined;
            if (source === undefined)
                throw new Error(`Unknown execution tree member: ${name}`);
            if (stat.size !== sizes[source] || niubashFileHash(file) !== NIUBASH_PIN.files[source]) {
                throw new Error(`Execution tree checksum mismatch: ${name}`);
            }
        }
    };
    walk('');
}
/** The reserved prepared namespace owns partial trees as well as obsolete versions. */
function preparedItems(home) {
    const current = path.resolve(home, 'dsh-ops/shells/niubash-prepared', NIUBASH_PREPARED_VERSION);
    return preparedNiubashEntries(current).map(target => ({
        kind: 'exec-tree', path: target, ...treeUsage(target),
        evidence: 'prepared-cache-namespace', decision: 'reclaimable',
        detail: 'offline confirmation required; non-current prepared cache directory',
    }));
}
/** Leftover per-call trees from older releases; no new execution tree is created. */
function execItems(tmpRoot) {
    let entries;
    try {
        entries = fs.readdirSync(tmpRoot, { withFileTypes: true });
    }
    catch {
        return [];
    }
    const items = [];
    for (const entry of entries) {
        if (!entry.name.startsWith('dsh-ops-niu-exec-'))
            continue;
        const target = path.join(tmpRoot, entry.name);
        if (!plainDirectory(target)) {
            items.push({ kind: 'exec-tree', path: target, bytes: 0, files: 0, evidence: 'legacy-execution-payload', decision: 'unverified', detail: 'not a plain directory' });
            continue;
        }
        const usage = treeUsage(target);
        const item = { kind: 'exec-tree', path: target, bytes: usage.bytes, files: usage.files, evidence: 'legacy-execution-payload', decision: 'unverified' };
        try {
            verifyExecutionTreeForReclaim(target);
            item.decision = 'reclaimable';
            item.detail = 'offline confirmation required; all existing members match the legacy payload layout';
        }
        catch (error) {
            item.detail = 'the legacy execution payload does not verify: ' + errorMessage(error);
        }
        items.push(item);
    }
    return items;
}
/**
 * Build the inventory without changing anything.
 * @param options - the home, named audit roots and clock.
 * @returns every candidate row, its evidence, and byte totals.
 */
export function cacheInventory({ home = dshHome(), roots = [], tmpRoot, now = Date.now() } = {}) {
    const canonicalTmp = canonical(tmpRoot ?? os.tmpdir());
    const items = [];
    const unreadable = [];
    const pending = planPendingSweep({ home, tmpRoot: canonicalTmp, now: () => now });
    unreadable.push(...pending.invalid);
    for (const item of pending.items) {
        items.push({
            kind: 'pending-scratch', path: item.scratch, bytes: item.measuredBytes, files: item.files,
            evidence: 'pending-record', decision: item.decision === 'reclaimable' ? 'reclaimable' : item.decision,
            ...(item.decision === 'reclaimable' ? {} : { detail: item.detail ?? 'unverified record' }),
        });
    }
    for (const sibling of niubashSiblings(home)) {
        if (!plainDirectory(sibling)) {
            items.push({ kind: 'niubash-sibling', path: sibling, bytes: 0, files: 0, evidence: 'niubash-provenance', decision: 'unverified', detail: 'not a plain directory' });
            continue;
        }
        const usage = treeUsage(sibling);
        const complete = niubashSiblingComplete(sibling);
        items.push({
            kind: 'niubash-sibling', path: sibling, bytes: usage.bytes, files: usage.files,
            evidence: 'niubash-provenance', decision: complete ? 'reclaimable' : 'unverified',
            ...(complete ? {} : { detail: 'the sibling does not verify against the compiled inventory' }),
        });
    }
    const ipc = bashIpcInventory({ home, confirmedStopped: true });
    items.push(...ipcRows(ipc, ipcPlan(ipc)));
    for (const root of roots)
        items.push(...auditItems(root));
    items.push(...spillItems(canonicalTmp, now));
    const executionRoots = new Set([canonicalTmp]);
    // Preserve discovery of old explicit and same-volume roots without importing
    // the removed per-call preparation code. Injected tmpRoot isolates fixtures.
    if (tmpRoot === undefined) {
        const configured = process.env.DSH_OPS_EXEC_ROOT?.trim();
        if (configured)
            executionRoots.add(canonical(path.resolve(configured)));
        for (const source of [niubashTarget(home), path.join(PACKAGE_ROOT, NIUBASH_PACKAGE_PATH)]) {
            const volume = path.parse(path.resolve(source)).root;
            if (volume.toLowerCase() !== path.parse(canonicalTmp).root.toLowerCase()) {
                executionRoots.add(canonical(path.join(volume, 'dsh-ops-exec')));
            }
        }
    }
    for (const root of executionRoots)
        items.push(...execItems(root));
    items.push(...preparedItems(home));
    const totals = { reclaimableBytes: 0, keptBytes: 0, unverifiedBytes: 0, files: 0 };
    for (const item of items) {
        totals.files += item.files;
        if (item.decision === 'reclaimable')
            totals.reclaimableBytes += item.bytes;
        else if (item.decision === 'kept')
            totals.keptBytes += item.bytes;
        else
            totals.unverifiedBytes += item.bytes;
    }
    return { root: { home, temp: canonicalTmp }, items, totals, unreadable };
}
/** Undo the read-only/Everyone deny seal used by older execution clones. */
function clearLegacyExecutionSeal(directory) {
    if (process.platform === 'win32') {
        const result = spawnSync('icacls.exe', [directory, '/remove:d', '*S-1-1-0', '/T', '/C', '/Q'], {
            windowsHide: true, encoding: 'utf8',
        });
        if (result.error)
            throw result.error;
        if (result.status !== 0)
            throw new Error(`Could not clear legacy execution ACL: ${result.stderr.trim()}`);
    }
    const walk = (current) => {
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
            const file = path.join(current, entry.name);
            const stat = fs.lstatSync(file);
            if (stat.isSymbolicLink())
                throw new Error(`Unsafe execution tree member: ${file}`);
            if (stat.isDirectory())
                walk(file);
            else if (stat.isFile() && (stat.mode & 0o200) === 0)
                fs.chmodSync(file, stat.mode | 0o200);
        }
    };
    walk(directory);
}
/** Remove one entry a previous run already renamed aside: a second rename would only lengthen the name. */
function removeAside(target) {
    try {
        fs.rmSync(target, { recursive: true, force: true });
        return { ok: true };
    }
    catch (error) {
        return { ok: false, detail: 'could not remove the aside: ' + errorMessage(error) };
    }
}
/** Rename one entry aside, then remove it; a failed removal leaves the aside for the next run. */
function removeAsAside(target, now, sealed = false) {
    const aside = target + '.reclaim-' + now.toString(36);
    try {
        // Legacy hardlinks may share these attributes with the source payload.
        // Only a verified tree and explicit offline confirmation reach this path.
        if (sealed)
            clearLegacyExecutionSeal(target);
        fs.renameSync(target, aside);
    }
    catch (error) {
        return { ok: false, detail: 'could not move it aside: ' + errorMessage(error) };
    }
    try {
        fs.rmSync(aside, { recursive: true, force: true });
        return { ok: true };
    }
    catch (error) {
        return { ok: false, detail: 'could not remove it: ' + errorMessage(error) };
    }
}
/**
 * Apply the inventory, or return it unchanged when apply is false.
 *
 * An apply run refuses outright without the offline confirmation: several of
 * these roots belong to processes that may still be running, and a partial
 * deletion is worse than a refusal.
 * @param options - the run inputs.
 * @returns the rows with their action and the bytes actually freed.
 */
export function cacheReclaim({ apply = false, allHostsStopped = false, kinds = CACHE_KINDS, ...options } = {}) {
    const home = options.home ?? dshHome();
    const now = options.now ?? Date.now();
    const log = options.log ?? (() => { });
    if (apply && !allHostsStopped)
        throw new CacheSafetyError('Stop every OPS host and Bash job, then confirm with --yes --all-hosts-stopped. No cache was changed.');
    const inventory = cacheInventory({ ...options, home, now, roots: options.roots ?? [] });
    const wanted = new Set(kinds);
    const result = { ...inventory, deletedBytes: 0, errors: 0 };
    // Both of these sweep every entry of their own ledger at once, so they run at most once per
    // command and each item then reads its own verdict out of that one pass. Calling them per item
    // re-swept the whole ledger and let only the first item claim the deletion.
    let pendingSweep;
    const sweepOnce = () => (pendingSweep ??= sweepPendingScratch({ home, tmpRoot: inventory.root.temp, now: () => now, log }));
    let siblingSweep;
    const siblingsOnce = () => (siblingSweep ??= reclaimNiubashSiblings(niubashTarget(home), { log }));
    // The sweep also discards records whose directory is gone, and that is the only place they go:
    // a run asked to reclaim them has to sweep even when no row looks reclaimable.
    if (apply && wanted.has('pending-scratch'))
        sweepOnce();
    for (const item of result.items) {
        if (!wanted.has(item.kind))
            continue;
        item.action = item.decision === 'unverified' ? 'unverified' : 'kept';
        // Both IPC families are decided and removed by one sweep below, never row by row: that sweep
        // retains by position in its own sorted list, so deleting one copy here moves the survivor.
        if (item.kind === 'ipc-quarantine' || item.kind === 'ipc-generation')
            continue;
        if (!apply || item.decision !== 'reclaimable')
            continue;
        try {
            if (item.kind === 'pending-scratch') {
                const sweep = sweepOnce();
                const removed = sweep.removed.includes(item.path);
                item.action = removed ? 'deleted' : (sweep.unverified.includes(item.path) ? 'unverified' : 'kept');
                if (removed)
                    result.deletedBytes += item.bytes;
            }
            else if (item.kind === 'niubash-sibling') {
                const decisions = siblingsOnce();
                const outcome = siblingOutcome(item, decisions.find((candidate) => candidate.path === item.path));
                item.action = outcome.action;
                if (outcome.detail === undefined)
                    delete item.detail;
                else
                    item.detail = outcome.detail;
                // A rename that failed, or a removal that removed nothing, is a failed reclaim: the
                // bytes are still on disk and the command must not exit 0 as if it had worked.
                if (outcome.failed === true)
                    result.errors += 1;
                // reused and restored are renames, not deletions: the bytes are still on disk.
                if (item.action === 'deleted')
                    result.deletedBytes += item.bytes;
            }
            else if (item.kind === 'exec-tree' && item.evidence === 'prepared-cache-namespace') {
                const removed = retirePreparedNiubash(item.path);
                item.action = removed ? 'deleted' : 'kept';
                if (removed)
                    result.deletedBytes += item.bytes;
                else {
                    item.detail = 'could not retire or remove the prepared cache directory';
                    result.errors += 1;
                }
            }
            else {
                const outcome = item.aside === true ? removeAside(item.path) : removeAsAside(item.path, now, item.kind === 'exec-tree');
                item.action = outcome.ok ? 'deleted' : 'kept';
                if (outcome.ok)
                    result.deletedBytes += item.bytes;
                if (!outcome.ok) {
                    item.detail = outcome.detail;
                    result.errors += 1;
                }
            }
        }
        catch (error) {
            item.action = 'kept';
            item.detail = errorMessage(error);
            result.errors += 1;
        }
    }
    if (apply) {
        // Both IPC families live under one lock and one retain rule, so they are reclaimed together
        // or not at all: a run that asked for only one of them would let the sweep delete the other.
        const ipcItems = result.items.filter((item) => item.kind === 'ipc-quarantine' || item.kind === 'ipc-generation');
        const requested = ['ipc-quarantine', 'ipc-generation'].filter((kind) => wanted.has(kind));
        const settle = (names) => {
            for (const item of ipcItems) {
                if (!wanted.has(item.kind) || !names.has(path.basename(item.path)))
                    continue;
                item.action = 'deleted';
                delete item.detail;
                result.deletedBytes += item.bytes;
            }
        };
        if (requested.length === 1) {
            for (const item of ipcItems) {
                if (item.decision !== 'reclaimable')
                    continue;
                item.detail = IPC_TOGETHER;
                if (wanted.has(item.kind))
                    item.action = 'kept';
            }
        }
        else if (requested.length === 2) {
            try {
                const reclaimed = reclaimBashGenerations(path.join(home, 'dsh-ops', 'bash-ipc'), currentBashIpcIdentity(undefined) ?? '', { confirmedStopped: true, retainQuarantine: QUARANTINE_RETAIN, log });
                settle(new Set(reclaimed.removed));
                for (const item of ipcItems) {
                    if (!wanted.has(item.kind) || item.decision !== 'reclaimable' || item.action === 'deleted')
                        continue;
                    // Planned and not removed: the sweep refused it, and the bytes are still there.
                    item.action = 'kept';
                    item.detail = 'the IPC sweep did not remove it; a later run retries';
                    result.errors += 1;
                }
            }
            catch (error) {
                result.errors += 1;
                log('dsh-ops: the Bash IPC cleanup failed: ' + errorMessage(error));
                for (const item of ipcItems) {
                    if (!wanted.has(item.kind) || item.decision !== 'reclaimable')
                        continue;
                    item.action = 'kept';
                    item.detail = 'the Bash IPC sweep failed: ' + errorMessage(error);
                }
            }
        }
    }
    return result;
}
/**
 * Byte totals for a set of rows.
 * @param items - the rows a command is about to print.
 * @returns reclaimable, kept and unverified bytes plus the file count.
 */
export function sumTotals(items) {
    const totals = { reclaimableBytes: 0, keptBytes: 0, unverifiedBytes: 0, files: 0 };
    for (const item of items) {
        totals.files += item.files;
        if (item.decision === 'reclaimable')
            totals.reclaimableBytes += item.bytes;
        else if (item.decision === 'kept')
            totals.keptBytes += item.bytes;
        else
            totals.unverifiedBytes += item.bytes;
    }
    return totals;
}
/** The inventory for one row, as one printable line. */
function formatCacheItem(item) {
    const bytes = item.bytes >= 1024 * 1024 ? (item.bytes / (1024 * 1024)).toFixed(1) + ' MiB' : (item.bytes / 1024).toFixed(1) + ' KiB';
    const state = item.action ?? item.decision;
    const detail = item.detail === undefined ? '' : ' — ' + item.detail;
    return state.padEnd(11) + ' ' + item.kind.padEnd(16) + ' ' + bytes.padStart(10) + '  ' + item.path + '  [' + item.evidence + ']' + detail;
}
/**
 * One Niubash sibling decision, as the inventory row reports it.
 *
 * The sibling sweep and the item loop run on their own schedules, and a decision used to be
 * matched to a row and then dropped: a removal that failed after the rename was reported as the
 * same "kept" as a tree that never verified, so a run that freed nothing exited 0.
 * @param item - the inventory row being decided.
 * @param decision - the sweep's verdict for that sibling, when it produced one.
 * @returns the action to report, plus why and whether a requested change failed.
 */
export function siblingOutcome(item, decision) {
    if (decision === undefined)
        return { action: 'kept' };
    const action = decision.action === 'reused' ? 'reused'
        : decision.action === 'restored' ? 'restored'
            : decision.action === 'removed' ? 'deleted' : 'kept';
    return { action,
        ...(decision.detail === undefined ? {} : { detail: decision.detail }),
        ...(decision.failed === true ? { failed: true } : {}),
        ...(decision.aside === undefined ? {} : { aside: decision.aside }) };
}
/**
 * "dsh-ops cache": report what OPS can reproduce on disk, and with --yes reclaim it.
 * @param action - "status" or "reclaim".
 * @param options - the CLI flags.
 * @returns the exit code: 0 success or preview, 1 a deletion failed, 2 a safety refusal.
 */
export function commandCache(action, { yes = false, dryRun = false, allHostsStopped = false, kinds, roots, json = false, home, now, } = {}) {
    if (action !== 'status' && action !== 'reclaim')
        throw new Error('Expected cache status or cache reclaim.');
    for (const kind of kinds ?? []) {
        if (!CACHE_KINDS.includes(kind))
            throw new Error('--kind must be one of ' + CACHE_KINDS.join(', ') + ', got ' + JSON.stringify(kind));
    }
    const apply = action === 'reclaim' && yes && !dryRun;
    if (apply && !allHostsStopped) {
        console.error('dsh-ops: stop every OPS host and Bash job, then confirm with --yes --all-hosts-stopped. No cache was changed.');
        return 2;
    }
    if (action === 'status' && yes)
        throw new Error('--yes applies to cache reclaim only.');
    const options = { ...(home === undefined ? {} : { home }), ...(now === undefined ? {} : { now }), roots: roots ?? [] };
    const report = apply
        ? cacheReclaim({ ...options, apply: true, allHostsStopped, ...(kinds === undefined ? {} : { kinds }) })
        : cacheInventory(options);
    const deletedBytes = apply ? report.deletedBytes : 0;
    const errors = apply ? report.errors : 0;
    const items = kinds === undefined ? report.items : report.items.filter((item) => kinds.includes(item.kind));
    // The three summary lines describe the rows above them: with --kind, the inventory's totals
    // counted families the reader does not see, so a filtered preview reported full sums.
    const totals = sumTotals(items);
    if (json) {
        console.log(JSON.stringify({
            action: apply ? 'reclaimed' : 'preview', root: report.root, items, totals,
            deletedBytes, errors, unreadable: report.unreadable,
        }, null, 2));
        return errors > 0 ? 1 : 0;
    }
    if (items.length === 0)
        console.log('dsh-ops cache: nothing to report');
    for (const item of items)
        console.log(formatCacheItem(item));
    console.log('');
    console.log('reclaimable: ' + (totals.reclaimableBytes / (1024 * 1024)).toFixed(1) + ' MiB; kept: '
        + (totals.keptBytes / (1024 * 1024)).toFixed(1) + ' MiB; unverified: '
        + (totals.unverifiedBytes / (1024 * 1024)).toFixed(1) + ' MiB');
    if (!apply)
        console.log('Preview only. Reclaim after stopping all OPS hosts: dsh-ops cache reclaim --yes --all-hosts-stopped');
    else
        console.log('reclaimed: ' + (deletedBytes / (1024 * 1024)).toFixed(1) + ' MiB; failed entries: ' + errors);
    return errors > 0 ? 1 : 0;
}
