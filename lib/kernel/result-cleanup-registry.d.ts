/** Why the last cleanup attempt did not complete. */
export type CleanupReason = 'read-only' | 'authority-changed' | 'cache-grant-changed' | 'timeout' | 'eperm' | 'other';
/** One root that still owes cleanup, as persisted under the temp directory. */
export interface CleanupRecord {
    version: number;
    root: string;
    /** sha256 of the session id; the ledger never stores the session id itself. */
    sessionHeading: string;
    workspaceRoot: string;
    createdAt: number;
    lastAttemptAt: number;
    attempts: number;
    lastReason: CleanupReason;
    /** Random id of the process that first registered the root. */
    hostBoot: string;
    state: 'pending';
}
/** What {@link registerCleanupRoot} needs from the caller. */
export interface CleanupRootInfo {
    sessionHeading: string;
    workspaceRoot: string;
}
/** Point the ledger at an explicit directory; production never calls this. */
export declare function setCleanupRegistryDir(dir: string | undefined): void;
/**
 * The one spelling a root path is compared by: resolved, without a trailing separator, with an
 * upper-case drive letter on Windows. A live root recorded in one spelling must still be
 * recognized when the sandbox grant or the collector names it in another (F216).
 */
export declare function cacheRootKey(root: string, platform?: string): string;
/** Every spelling of one root that names the same directory, including the OS's long form. */
export declare function comparableRootKeys(root: string, platform?: string): string[];
/** Record that this process currently owns the root (GC must exclude it). */
export declare function markCleanupRootLive(root: string): void;
/** Record that this process no longer owns the root; a pending record may still exist. */
export declare function releaseCleanupRootLive(root: string): void;
/** Roots this process is using right now. */
export declare function liveCleanupRoots(): ReadonlySet<string>;
/** Roots this process created and has not yet reclaimed. */
export declare function ownedCleanupRoots(): ReadonlySet<string>;
/** Forget every process-local fact about the root, including its owned flag. */
export declare function forgetCleanupRoot(root: string): void;
    delays?: readonly number[];
    wait?: (ms: number) => void;
}): void;
/**
 * Register a root before its storage handle is returned. An existing record keeps its original
 * creation facts and attempt history; a rewrite only refreshes the ownership facts.
 * @param root - the absolute result-cache root.
 * @param info - bounded ownership facts.
 * @param now - current time, for tests.
 * @returns the persisted record, or undefined when the ledger cannot be written.
 */
export declare function registerCleanupRoot(root: string, info: CleanupRootInfo, now?: number): CleanupRecord | undefined;
/**
 * Record a failed cleanup attempt, keeping the root pending for a later authorized retry.
 * @param root - the absolute result-cache root.
 * @param reason - classified failure, bounded to a known value.
 * @param now - current time, for tests.
 * @returns the updated record, or undefined when the root was never registered.
 */
export declare function recordCleanupFailure(root: string, reason: CleanupReason, now?: number): CleanupRecord | undefined;
/** Remove a record whose cleanup completed (or whose root no longer exists). */
/** @returns whether the record file is gone; a ledger that refuses the delete is retried next pass. */
export declare function completeCleanupRoot(root: string): boolean;
/** Every pending record, in directory order, bounded to {@link MAX_CLEANUP_RECORDS}. */
export declare function listPendingCleanup(dir?: string): CleanupRecord[];
