/** Scoped replacement controller. Missing counterparts always leave official tools available. */
import type { Context } from '../adapter/dsh/types.js';
import type { PublicationGate } from './types.js';
/** Product-independent mapping; publication and replacement remain separate choices. */
export interface ReplacementPublication {
    id: string;
    targets: ReadonlyMap<string, string>;
    gate: PublicationGate;
    keepOfficial(): boolean;
}
/** The visible outcome of one settled counterpart value: an unrecoverable Bash runtime stage (#962). */
export declare function unrecoverableCounterpartRuntime(value: unknown): boolean;
/** Per-agent fail-open latch: readable, releasable, resettable at a turn boundary. */
export interface CounterpartLatch {
    has(agent: object): boolean;
    /** True only for the first latch, so one warning per latch. */
    latch(agent: object): boolean;
    release(agent: object): void;
    /** True when at least one listed agent was latched. */
    reset(agents: Iterable<object>): boolean;
}
export declare function counterpartLatch(): CounterpartLatch;
/** Select the official fallback and its counterpart in the same host resolve. */
/** Official names one agent's scope hides once its replacements are live (0.3.0 restrictions). */
export declare function restrictionTargets(input: {
    targets: ReadonlyMap<string, string>;
    keep: boolean;
    allowed: boolean;
    broken: boolean;
    live: (name: string) => boolean;
}): string[];
export declare function mountReplacements(root: Context, publication: ReplacementPublication): void;
