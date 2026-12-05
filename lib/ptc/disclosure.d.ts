import type { ApiName } from '../capabilities/registry.js';
export interface DisclosurePlan {
    full: boolean;
    pool: ApiName[];
    firstRound: ApiName[];
    loader: boolean;
    loadable: ApiName[];
}
export declare function disclosurePlan(config: {
    allowedTools: readonly ApiName[];
    alwaysLoaded: readonly ApiName[];
    disclosurePolicy?: string | undefined;
}, resident: boolean, dynamic: boolean): DisclosurePlan;