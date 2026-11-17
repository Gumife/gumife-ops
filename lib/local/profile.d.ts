/** Names this fork publishes under; they must match package.json and dsh-plugin.json. */
export declare const IDENTITY: Readonly<{
    packageName: string;
    pluginName: string;
}>;
/** The built-in presets this fork retires. */
export declare const RETIRED_MODES: readonly string[];
/** The components that exist only for a retired mode. */
export declare const RETIRED_COMPONENTS: readonly string[];
/** Whether this fork registers a retired preset with the host registry at start-up. */
export declare const REGISTER_RETIRED_PRESETS: boolean;
/** Behaviour this fork chooses on purpose where upstream ships no switch. */
export declare const POLICIES: Readonly<{
    batchingGuidance: (mode: string) => boolean;
}>;
export declare function keepModes<T extends string>(ids: readonly T[]): readonly T[];
export declare function keepComponents<T extends string>(ids: readonly T[]): readonly T[];
export declare function withoutRetiredModes<T>(record: Readonly<Record<string, T>>): Record<string, T>;