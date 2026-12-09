/** Bounded outcome facts persisted as host presentation metadata: replayable for UIs, never model-facing. */
export declare const OUTCOME_META = "opsOutcome";
type Json = string | number | boolean | null | Json[] | {
    [key: string]: Json;
};
};
/** dsh-tools `output.presentationMeta` for Native tools whose model text is not a JSON envelope. */
export declare function presentationMeta(_args: unknown, value: unknown): Json;
export {};
