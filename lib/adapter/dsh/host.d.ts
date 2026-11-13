import type { AtomicApi, BootApi, Context } from './types.js';
export interface CarrierHost {
    boot: BootApi;
    yaml: typeof import('yaml');
    atomic: AtomicApi;
}
/** Resolve a DSH message constructor only when an admitted message is created. */
export declare function loadUserMessage(): Promise<typeof import('@deepseek-ai/dsh-llm').createUserMessage>;
export declare function service<T>(ctx: Pick<Context, 'get'>, name: string): T | undefined;
/** Scope helpers are deliberately lazy: load-time plugin evaluation needs no DSH scope package. */
export declare function loadScopes(): Promise<typeof import('@deepseek-ai/dsh-scope')>;
export declare function loadCarrierHost(anchor: string): Promise<CarrierHost>;
