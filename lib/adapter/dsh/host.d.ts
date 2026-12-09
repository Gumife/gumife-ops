import type { AtomicApi, BootApi, Context } from './types.js';
export interface CarrierHost {
    boot: BootApi;
    yaml: typeof import('yaml');
    atomic: AtomicApi;
}
/** Resolve a DSH message constructor only when an admitted message is created, from the copy the running host uses. */
export declare function loadUserMessage(): Promise<typeof import('@deepseek-ai/dsh-llm').createUserMessage>;
export declare function service<T>(ctx: Pick<Context, 'get'>, name: string): T | undefined;
type Scopes = typeof import('@deepseek-ai/dsh-scope');
/** Whether two file URLs name the same module on disk, whatever their spelling. */
export declare function sameModule(a: string | undefined, b: string | undefined): boolean;
/** The module the running host was started from, when argv names one (not a single executable). */
export declare function hostEntry(): string | undefined;
/** The profile tree this process serves; a copy resolved there may be another bundle's hoist. */
export declare function profileLayer(): string;
/**
 * The running host entry through its real path, for a module-resolution anchor.
 *
 * A published bin is a symlink (`bin/dsh` → `lib/bin.js`), and a require
 * anchored on the link resolves from the `bin` directory instead of the host
 * package's module tree. Resolving the link first points the anchor at the host
 * copy every other module in this process uses.
 * @param entry - the entry path; defaults to {@link hostEntry}.
 * @returns the canonical absolute entry, or undefined when there is none.
 */
export declare function hostEntryAnchor(entry?: string | undefined): string | undefined;
/** Load the scope helpers from the copy the running host uses, not a second copy. */
export declare function loadScopes(): Promise<Scopes>;
export {};
