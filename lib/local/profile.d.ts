/** Names this fork publishes under; they must match package.json and dsh-plugin.json. */
export declare const IDENTITY: Readonly<{
    packageName: 'dsh-ops-local';
    pluginName: 'dsh-ops-local';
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
/** Switch paths this fork keeps readable but does not put on the page. */
export declare const UNEXPOSED_SWITCHES: readonly (readonly string[])[];
/** The Bash executor rungs this fork offers. */
export declare const EXECUTOR_OFFERED: readonly string[];
/** The rung a row with no saved `bashPath` reads as. */
export declare const EXECUTOR_FALLBACK: 'git';
/** Drop every unexposed switch from a page field list. */
export declare function keepExposed<T extends { readonly path: readonly string[] }>(fields: readonly T[]): T[];
/** Drop every retired group, and unexposed switches inside the rest. */
export declare function keepGroups(groups: readonly { readonly id: string; readonly fields: readonly { readonly path: readonly string[] }[] }[]): { readonly id: string; readonly fields: readonly { readonly path: readonly string[] }[] }[];
/** Drop every default whose section is a retired mode. */
export declare function keepDefaults(defaults: Readonly<Record<string, boolean>>): Record<string, boolean>;