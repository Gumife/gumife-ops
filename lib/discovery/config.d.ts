import { DISCOVERY_TERMS } from '../capabilities/discovery.js';
export type DiscoverableName = keyof typeof DISCOVERY_TERMS;
export interface DiscoveryConfig {
    enabled: boolean;
    maxResults: number;
    allowedTools: DiscoverableName[];
    alwaysLoaded: DiscoverableName[];
    binaryPath?: string;
    required: boolean;
    denyCredentialReads: boolean;
    toolCallTimeoutMs?: number;
}
export declare function resolveDiscoveryConfig(raw?: unknown): DiscoveryConfig;
