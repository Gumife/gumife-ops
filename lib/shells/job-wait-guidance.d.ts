/** Conditional guidance after an observed delay; never changes execution or results. */
import type { Context } from '../adapter/dsh/types.js';
import type { ConsumerGate } from '../consumer/types.js';
export declare const JOB_WAIT_GUIDANCE = "If you are waiting for an existing host job, use job_output({ wait: true }) with its jobId instead of a separate sleep and later poll. A delay for an external service can still be appropriate when there is no host job to wait for. This hint does not mean a job is running.";
/** The delay a complete standalone sleep command asks for, in seconds, or null for anything else. */
export declare function standaloneSleepSeconds(command: unknown): number | null;
/** The shortest standalone sleep that earns the post-execute hint, in seconds. */
export declare const LONG_SLEEP_HINT_SECONDS = 20;
/** Only complete standalone bounded commands qualify; loops and compounds remain opaque. */
export declare function isLongStandaloneSleep(command: unknown): boolean;
/** The shortest standalone sleep that is denied before it ever runs, in seconds. */
export declare const LONG_SLEEP_DENY_SECONDS = 5;
/** Why a standalone sleep is denied, and what replaces it. */
export declare const LONG_SLEEP_DENIAL: string;
/** The pre-execute decision for one shell command, or null when it may run. */
export declare function longSleepDenial(command: unknown): {
    kind: 'deny';
    reason: string;
    info: { sleepSeconds: number; alternatives: string[] };
} | null;
export declare function mountLongSleepDenial(ctx: Context, id: string, gate: ConsumerGate): void;
export declare function mountJobWaitGuidance(ctx: Context, id: string, gate: ConsumerGate): void;
