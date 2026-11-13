/** Stable, scoped PTC definitions; DSH resolves selection once per model step. */
import type { Agent, Context } from '../adapter/dsh/types.js';
export { resolvePtcConfig } from '../config.js';
export declare const name = "dsh-ops-ptc";
/** Consumer routing controls; invocation authority always remains host-owned. */
export interface PtcGate {
    guidance?: boolean;
    resident?: boolean;
    dynamic?: boolean;
    allows(agent: Agent): boolean;
    watch?(notify: () => void): () => void;
}
export declare function apply(root: Context, rawConfig: unknown, gate?: PtcGate): void;
export declare function mountPtc(root: Context, rawConfig: unknown, gate?: PtcGate): void;
