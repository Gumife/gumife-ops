/** The only directory name the collector may remove. */
export declare const RESULT_CACHE_ROOT_NAME: RegExp;
/** Operator-visible retention budget; the config resolver owns the shipped defaults. */
export interface ResultCacheBudget {
    /** Aggregate root count over every `dsh-ops-results-*` root; 0 reports without evicting data. */
    maxRoots: number;
    /** Aggregate byte count over every `dsh-ops-results-*` root; 0 reports without evicting data. */
    maxTotalBytes: number;
    /** Minimum idle time before a root is touched; 0 disables the grace period. */
    maxAgeMs: number;
    /** When false the collector reports only and removes nothing. */
    sweepEnabled: boolean;
}
/** How a root looks from the outside. */
export type ResultCacheRootState = 'empty' | 'lock-only' | 'data' | 'live' | 'unknown';
/** One scanned root, bounded to plain facts. */
export interface ResultCacheRootReport {
    name: string;
    state: ResultCacheRootState;
    bytes: number;
    files: number;
    ageMs: number;
    pending: boolean;
    reclaimable: boolean;
    reason?: string;
}
/** What one collector pass found and did. */
export interface ResultCacheGcReport {
    dir: string;
    scanned: number;
    roots: number;
    totalBytes: number;
    pending: number;
    /** Pending records this pass dropped because their root was already gone or empty. */
    settled: number;
    /** Pending records whose root is a granted temp directory: reported, never swept or dropped here. */
    legacy: number;
    reclaimable: number;
    reclaimableBytes: number;
    planned: number;
    /** True when an explicitly configured aggregate budget is exceeded; data roots are reported, never removed. */
    overBudget: boolean;
    applied: boolean;
    removed: number;
    removedBytes: number;
    retained: number;
    durationMs: number;
    /** How many scanned roots are in each state; unknown and live roots are not counted as roots. */
    states: Record<ResultCacheRootState, number>;
    errors: string[];
    /** How many selected roots a remover refused; each one left the pass to its neighbours. */
    failed: number;
    /** Why the removal loop ended early, when it did. */
    stoppedBy?: 'max-roots' | 'max-duration' | 'consecutive-failures';
    details: ResultCacheRootReport[];
}
/** One pass's removals, as the loop reports them back to the pass. */
export interface ReclaimOutcome {
    removed: number;
    removedBytes: number;
    /** Roots whose ledger record the completer confirmed gone; `pending` depends on this, not on `removed`. */
    recordsDropped: number;
    errors: string[];
    failed: number;
    stoppedBy?: 'max-roots' | 'max-duration' | 'consecutive-failures';
}
/**
 * Remove the selected roots, one at a time, recording a refusal instead of ending the pass.
 * @param selected - the roots the policy marked reclaimable, in scan order.
 * @param options - the remover, the completer, the bounds, and the clock.
 * @returns what happened, ready to merge into the pass report.
 */
export declare function reclaimSelected(selected: {
    name: string;
    root: string;
    bytes: number;
}[], options: {
    remove: (inspection: unknown) => void;
    /** Answers whether the ledger record is really gone; a false verdict is reported, not counted. */
    complete: (root: string) => boolean;
    maxRoots: number;
    maxDurationMs: number;
    started: number;
    now: () => number;
}): ReclaimOutcome;
/** Collector inputs; production supplies the validated budget. */
export interface ResultCacheGcOptions {
    budget: ResultCacheBudget;
    /** Directory that holds `dsh-ops-results-*` roots; defaults to the canonical temp directory. */
    dir?: string;
    /** false plans without deleting; true performs the planned removals. */
    apply?: boolean;
    /** `all` scans every root; `owned` considers only roots this process created. */
    scope?: 'all' | 'owned';
    now?: number;
    /** Bound on removed roots in one pass. */
    maxRootsPerTick?: number;
    /** Bound on the wall-clock time spent removing in one pass. */
    maxDurationMs?: number;
    /** Remover seam; production uses the module's own bottom-up removal. */
    remove?: (inspection: unknown) => void;
    /** Completion seam paired with `remove`; production uses the cleanup registry. */
    complete?: (root: string) => boolean;
}
/**
 * Install the validated budget the result lifecycle should sweep with. An undefined budget
 * disables sweeping, which is what a row without the section, or a test, wants.
 * @param budget - the validated retention budget.
 * @param options - startup delay override, used by tests.
 */
export declare function configureResultCacheGc(budget: ResultCacheBudget | undefined, options?: {
    startupDelayMs?: number;
    dir?: string;
}): void;
/** Whether a sweep is configured for this process. */
export declare function resultCacheGcConfigured(): boolean;
/**
 * Schedule the start-up sweep. It is deferred and unref'd so plugin start is never delayed by
 * scanning the temp directory, and one schedule per process is enough.
 * @param delayMs - override the configured delay.
 * @returns nothing; failures are the collector's own report, never a startup error.
 */
export declare function scheduleStartupResultCacheGc(delayMs?: number): void;
/** Run the configured sweep now; undefined when no budget is configured. */
export declare function runConfiguredResultCacheGc(scope: 'all' | 'owned'): ResultCacheGcReport | undefined;
/**
 * What one pending record still owes: an empty or missing root owes nothing.
 * @param record - one pending record from the ledger.
 * @param live - roots this process is still using.
 */
export declare function pendingRecordState(record: { readonly root: string }, live?: Set<string>): 'gone' | 'empty' | 'owe' | 'live' | 'foreign' | 'unreadable';
/**
 * Drop ledger records whose root was never a result-cache root; deletes nothing on disk.
 * @param options - age floor and clock, for tests.
 */
export declare function forgetLegacyCleanupRoots(options?: { olderThanMs?: number; now?: number }): {
    inspected: number;
    forgotten: number;
    kept: number;
    failed: number;
};
/**
 * Scan, plan and (optionally) apply one bounded collection pass.
 * @param options - budget, scope and bounds.
 * @returns the bounded report; never throws for a root it cannot inspect.
 */
export declare function runResultCacheGc(options: ResultCacheGcOptions): ResultCacheGcReport;
