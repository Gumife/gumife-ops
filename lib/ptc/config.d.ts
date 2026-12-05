export { PTC_RESIDENT_TOOLS } from '../capabilities/registry.js';
import type { FileToolName, PtcToolName } from '../capabilities/registry.js';
export type ApiName = FileToolName | PtcToolName;
export declare const PTC_LOADABLE_TOOLS: readonly ApiName[];
/** The explicit first-round disclosure tier of a PTC row (#986/#979). */
export type DisclosurePolicy = 'on-demand' | 'full';
export interface PtcConfig {
    binaryPath?: string;
    required: boolean;
    allowedTools: ApiName[];
    alwaysLoaded: ApiName[];
    disclosurePolicy: DisclosurePolicy;
    toolCallTimeoutMs?: number;
}
export declare function parsePtcConfig(raw?: unknown): PtcConfig;
