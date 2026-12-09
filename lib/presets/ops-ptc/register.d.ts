import type { Context } from '../../adapter/dsh/types.js';
/** The preset id the host preset registry publishes under. */
export declare const PRESET_ID = "ops-ptc";
/**
 * The shipped preset fragment, resolved from the compiled module (so
 * `lib/presets/ops-ptc/register.js` finds `<package>/presets/ops-ptc.patch.yml`).
 */
export declare const FRAGMENT_FILE: string;
/** One child plugin row of a preset declaration, in the loader's own dialect. */
export interface PresetPlugin {
    readonly id?: string;
    readonly name: string;
    readonly group?: boolean;
    readonly disabled?: unknown;
    readonly config?: unknown;
}
/** Identity, display fields and child plugins the registry accepts for one preset. */
export interface PresetDefinition {
    readonly id: string;
    readonly name?: string;
    readonly description?: string;
    readonly order?: number;
    readonly plugins: readonly PresetPlugin[];
}
/** The registry's `selectedDefault` reference: a read-only volatile snapshot. */
export interface DefaultSelection {
    get(): string | undefined;
}
/** The registry fields the default-preset switch reads. */
export interface PresetRegistryConfig {
    readonly default: string;
    readonly selectedDefault?: DefaultSelection;
}
/** The slice of the host `agentPresets` service this registration needs. */
export interface PresetRegistry {
    readonly config: PresetRegistryConfig;
    readonly defaultId: string;
    register(definition: PresetDefinition): Promise<() => Promise<void>>;
}
/** The slice of the host settings service used to persist the selected default. */
export interface SettingsService {
    update(namespace: string, patch: Record<string, unknown>): Promise<unknown>;
}
/** One parsed loader patch list, as the host's `loadOverlayPatches` returns it. */
export type FragmentLoader = (binName: string, file: string) => readonly unknown[];
/** Test seams; production calls pass nothing. */
export interface RegistrationOptions {
    /** Replace the host fragment parser (tests only). */
    load?: FragmentLoader;
    /** Replace the warning sink (tests only); defaults to the row logger. */
    warn?: (message: string) => void;
    /** Replace the fragment path (tests only); defaults to {@link FRAGMENT_FILE}. */
    file?: string;
    /** Replace the host entry anchor (tests only); defaults to `process.argv[1]`. */
    hostEntry?: string;
    /** The row's force-default switch; absent keeps the shipped default (on). */
    forceDefault?: boolean;
}
/** The subset of the host boot package this registration needs. */
export interface AppBootApi {
    loadOverlayPatches?: FragmentLoader;
}
/** One loaded host boot copy: the module file and the parser this module needs. */
export interface ResolvedAppBoot {
    readonly file: string;
    readonly load: FragmentLoader;
}
/**
 * Resolve and load the host boot package that owns `loadOverlayPatches`.
 *
 * A bare import from this installed package misses the host copy in a profile
 * layout that does not hoist it. The host entry is reached through its real path
 * because the published bin is a symlink. A copy that resolves but does not load
 * (or lacks the parser) is skipped instead of failing the registration.
 * @param hostEntryPath - entry to anchor on; tests inject one; defaults to argv.
 * @returns the resolved module file and its loader, or undefined when no copy loads.
 */
export declare function resolveAppBoot(hostEntryPath?: string): Promise<ResolvedAppBoot | undefined>;
/**
 * Register the ops-ptc preset once the host registry is available.
 *
 * The call is synchronous by design: the registration itself is asynchronous,
 * and a delay or failure must never delay the row's tools. Disposal releases the
 * registration through the same injected context that created it; a remount
 * injects a new context and registers again.
 * @param root - this plugin row's context.
 * @param options - test seams; production passes none.
 * @returns nothing; the work continues in the background.
 */
export declare function registerOpsPtcPreset(root: Context, options?: RegistrationOptions): void;
