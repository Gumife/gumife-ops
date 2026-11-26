/** Stable, scoped PTC definitions; DSH resolves selection once per model step. */
import type { Agent, Context } from '../adapter/dsh/types.js';
export { resolvePtcConfig } from '../config.js';
export declare const name = "dsh-ops-ptc";
/** Consumer routing controls; invocation authority always remains host-owned. */
export interface PtcGate {
    guidance?: boolean;
    resident?: boolean;
    dynamic?: boolean;
    /** Deliver the program-shape batch notice through tool-result context. */
    batching?: boolean;
    /** Emit one structured line per delivered notice; observation only, never context. */
    telemetry?: boolean;
    /**
     * Ask the shell slot for another publish pass (its own reconcile) and report whether
     * bash resolves afterwards. Provided only when a shell slot in this profile owns
     * bash; the loader offers the name and is answered with the resulting view, never
     * with an assumption that the pass worked.
     */
    recoverBash?(agent: Agent, signal?: AbortSignal): Promise<boolean>;
    allows(agent: Agent): boolean;
    watch?(notify: () => void): () => void;
}
export declare function apply(root: Context, rawConfig: unknown, gate?: PtcGate): void;
export declare function mountPtc(root: Context, rawConfig: unknown, gate?: PtcGate): void;
