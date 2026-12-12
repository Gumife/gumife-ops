/** Runs shell runners in order and returns the first answer that is not a refusal. */
export declare function chainRuns(...runs: (Function | undefined)[]): Function | undefined;
