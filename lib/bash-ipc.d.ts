export { recoverBashLifecycleLock } from './bash-ipc-lifecycle.js';
interface Runtime {
    file: string;
    env?: NodeJS.ProcessEnv;
    runtime?: string;
}
/** How many quarantined copies offline cleanup keeps beside the current generation. */
export declare const QUARANTINE_RETAIN = 2;
/** The one actionable explanation for a bash that restricted modes cannot run (#42). */
export declare function restrictedRemedy(file: string, source: string | undefined, why: string): string;
/** Whether restricted modes can run this bash, without copying or building anything. */
export declare function restrictedCompatibility(file: string, { platform }?: {
    platform?: NodeJS.Platform;
}): {
    compatible: boolean;
    reason: string;
    msysSha256?: undefined;
    expectedSha256?: undefined;
} | {
    compatible: boolean;
    msysSha256: string;
    expectedSha256: unknown;
    reason: string;
};
/** Per-call PATH for the verified private MSYS tree. */
export declare function privateRuntimePath(target: string, inheritedPath?: string): string;
    delays?: readonly number[];
    wait?: (ms: number) => void;
}): void;
}): string;
/** A directory under `<DSH_HOME>/dsh-ops/bash-ipc` and what it costs on disk. */
export interface BashIpcEntry {
    name: string;
    kind: 'generation' | 'quarantine' | 'staging' | 'retired' | 'other';
    bytes: number;
    files: number;
    mtimeMs: number;
    current: boolean;
}
/** The cache as an operator report: every entry, the verified bytes, and what the next sweep may drop. */
export interface BashIpcInventory {
    root: string;
    current: string | null;
    generations: number;
    entries: BashIpcEntry[];
    totalBytes: number;
    reclaimableBytes: number;
}
/**
 * Read the Bash IPC cache without changing it. This is the discoverability the issue came from:
 * an upgrade used to grow the directory silently and neither `bash-runtime status` nor
 * `ladder` mentioned it.
 *
 * `current` is the identity this deployment would use, when it can be computed; all generations
 * except the one retained for the previous deployment are reclaimable.
 */
export declare function bashIpcInventory({ home, current, stagingTtlMs, confirmedStopped, retainQuarantine, now }?: {
    home?: string;
    current?: string | null;
    stagingTtlMs?: number;
    confirmedStopped?: boolean;
    retainQuarantine?: number;
    now?: () => number;
}): BashIpcInventory;
/** What a sweep removes: generation names (not paths), kept names, and the bytes freed. */
export interface BashIpcReclaimResult {
    removed: string[];
    kept: string[];
    bytes: number;
}
/**
 * The sweep as a child process: `{ file, args }` for `spawn`.
 *
 * A sweep that finds a retired generation deletes it — 300 MB over 4,782 files measured 3.0 s of
 * synchronous work on this machine — and the command path used to pay that on the host thread.
 * The child pays it instead (F14); the next window retries anything it missed.
 */
export declare function sweepCommand(root: string, identity: string): {
    file: string;
    args: string[];
};
/**
 * Retire every generation beyond the current one and one retained predecessor.
 *
 * Only managed, never-leased trees are automatically eligible. Leased/legacy trees are retained:
 * neither a successful rename nor host PID exit proves a shell descendant has finished.
 * Offline confirmedStopped cleanup is an explicit operator assertion covering ALL hosts and shells.
 * Even then, unmarked/linked trees are not removed. Rename failures always preserve the source.
 *
 * `retain` and the filesystem calls are injectable so the bound can be asserted without a real
 * 412 MB payload, and without waiting for Windows to release a directory.
 */
export declare function reclaimBashGenerations(root: string, current: string, { retain, confirmedStopped, dryRun, stagingTtlMs, retainQuarantine, rename, remove, now, log, }?: {
    retain?: number;
    confirmedStopped?: boolean;
    dryRun?: boolean;
    stagingTtlMs?: number;
    retainQuarantine?: number;
    rename?: (from: string, to: string) => void;
    remove?: (target: string) => void;
    now?: () => number;
    log?: (message: string) => void;
}): BashIpcReclaimResult;
/**
 * The identity this deployment would stage, without staging it. Reading and patching the pinned
 * payload is safe and writes nothing; any failure means "unknown", never a cache creation.
 */
export declare function currentBashIpcIdentity(file: string | undefined, { platform }?: {
    platform?: NodeJS.Platform;
}): string | null;
/** The inventory plus the identity of the resolved bash, for the CLI reports. */
export declare function bashIpcReport(file: string | undefined, { home, platform, stagingTtlMs, confirmedStopped, now }?: {
    home?: string;
    platform?: NodeJS.Platform;
    stagingTtlMs?: number;
    confirmedStopped?: boolean;
    now?: () => number;
}): BashIpcInventory;
/** @param {string} file
 * @param {{home?: string, platform?: NodeJS.Platform, source?: string}} options */
export declare function confinedBash(file: string, { home, platform, source }?: {
    home?: string;
    platform?: NodeJS.Platform;
    source?: string;
}): Runtime;
