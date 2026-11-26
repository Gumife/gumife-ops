/** Registry writes share one refusal window across all rows in a host root. */
import type { Context } from '../adapter/dsh/types.js';
/** Whether a publication owner can still apply effects (uid retained but UNLOADING refuses them). */
export declare function publicationOwnerLive(ctx: Context): boolean;
export declare function publicationError(error: unknown): string;
export declare function appendReentry(error: unknown): boolean;
/** Admission outcome. Later withdrawal leaves the original readiness verdict intact. */
export type PublicationLeaseState = 'pending' | 'settled' | 'cancelled' | 'failed';
/**
 * Retain the exact scoped registry action and undo. Only a host append refusal
 * is deferred; ordinary errors remain synchronous for lifecycle rollback.
 * A queued registration is not visible/admitted until the host accepts it.
 * Disposed owners return a tracked cancelled lease; readiness never reports success.
 * Cancel before disposing a row so pending work can never revive its context.
 */
export declare function publicationRegistration(ctx: Context, apply: () => (() => void)): () => void;
/** Verdict of one tracked registration handle: only `settled` means the host accepted it. */
export declare function publicationLeaseState(dispose: () => void): PublicationLeaseState;
/** Why a cancelled or failed lease never became live. */
export declare function publicationLeaseError(dispose: () => void): unknown;
/** Immediate verification must wait for an owed registry write to settle. */
export declare function publicationPending(dispose: () => void): boolean;
export declare function publicationReady(dispose: () => void): Promise<void>;
