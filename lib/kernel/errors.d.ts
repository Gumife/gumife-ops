import type { EffectState, FailureStatus, RetryPolicy } from './outcome.js';
export interface ErrorPolicy {
    readonly status: FailureStatus;
    readonly retry: RetryPolicy;
}
/** Effects dominate retry advice: a failed receipt never licenses replaying a possible write. */
export declare function errorPolicy(code: string, effectState?: EffectState): ErrorPolicy;
