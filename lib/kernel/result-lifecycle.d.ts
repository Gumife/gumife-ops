import { type CleanupReason } from './result-cleanup-registry.js';
export interface ResultSession {
    id: string;
    header?: {
        cwd?: string;
    };
}
export interface LifecycleHost {
    root?: object;
    on(name: 'session/disposed', callback: (session: ResultSession) => void): unknown;
    on(name: 'session/event', callback: (session: ResultSession, event: {
        type: string;
    }) => void): unknown;
    effect(callback: () => (() => Promise<void>), label: string): unknown;
    logger?: {
        warn?: (message: string) => void;
    };
}
/** A reopened persisted session receives a fresh authority binding, even with the same id. */
export declare function resultSessionNonce(ctx: Pick<LifecycleHost, 'root'>, session: ResultSession): string;
/**
 * Register the physical cleanup of one cache root.
 * @param ctx - the lifecycle owner.
 * @param session - the live session that owns the root.
 * @param key - the in-process cache identity.
 * @param cleanup - the purge; it must throw when physical cleanup did not complete.
 * @param root - the absolute cache root, recorded when cleanup is deferred.
 */
export declare function registerResultCleanup(ctx: Pick<LifecycleHost, 'root'>, session: ResultSession, key: string, cleanup: () => Promise<void>, root?: string): void;
export declare function withResultSession<T>(ctx: Pick<LifecycleHost, 'root'>, session: ResultSession, signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<T>): Promise<T>;
    completed: number;
    pending: number;
}>;
export declare function expireResultSession(ctx: Pick<LifecycleHost, 'root' | 'logger'>, session: ResultSession, disposed?: boolean): Promise<void>;
/** Each component owns its listeners. Last-owner teardown expires remaining sessions. */
export declare function mountResultLifecycle(ctx: LifecycleHost): void;
