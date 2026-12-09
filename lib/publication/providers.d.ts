/** Exact visible OPS registrations supply Native projections; no shared registry mutation. */
import type { ToolDefinition } from '../adapter/dsh/types.js';
import type { Context } from '../adapter/dsh/types.js';
interface Host {
    root?: object;
    emit?(name: 'tools/change'): unknown;
    get(name: 'tools'): {
        definitions(scope?: object): readonly ToolDefinition[];
    } | undefined;
}
export interface NativeProvider {
    definition: ToolDefinition;
    scope: unknown;
    active: boolean;
    inheritable: boolean;
    priority: number;
}
export declare function nativeProviderReady(dispose: () => void): Promise<void>;
export declare function registerNativeProvider(ctx: Context, definitions: ToolDefinition[], register: (tool: ToolDefinition) => (() => void), options?: {
    inheritable?: boolean;
    priority?: number;
}): Promise<() => void>;
/** Callers that already resolved the public scope API can commit synchronously. */
export declare function registerNativeProviderAtScope(ctx: Context, scope: unknown, definitions: ToolDefinition[], register: (tool: ToolDefinition) => (() => void), options?: {
    inheritable?: boolean;
    priority?: number;
}): () => void;
/** Capture before publishing PTC: external restrictions and sibling scopes remain authoritative. */
export declare function nativeProviders(ctx: Host, scope: unknown, respectSelections?: boolean): NativeProvider[];
export {};
