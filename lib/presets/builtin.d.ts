/** Built-in defaults are plans for the same assembler used by external presets. */
import type { Context } from '../adapter/dsh/types.js';
import { type DiscoveryConfig } from '../discovery/config.js';
import { type ModeConfig } from './config.js';
import type { ModeId } from './types.js';
export declare function replacementTargets(mode: ModeId, platform?: string, hidePwsh?: boolean): ReadonlyMap<string, string>;
export declare function applyMode(root: Context, rawConfig: unknown, mode: ModeId): void;
export interface BuiltinConsumerOptions {
    discovery?: DiscoveryConfig;
    enabled?: boolean;
    dynamic?: boolean;
}
export declare function applyResolvedMode(root: Context, config: ModeConfig, mode: ModeId, options?: BuiltinConsumerOptions): void;
