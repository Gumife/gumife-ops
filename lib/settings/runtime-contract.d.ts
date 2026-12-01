/** Shared strict descriptors for operator-only settings actions; no host value imports. */
import type { InvocationDescriptor, RemoteResult } from '../adapter/dsh/types.js';
export declare const RUNTIME_ACTIONS: readonly ["install-bash", "remove-bash", "upgrade-pwsh"];
export type RuntimeAction = typeof RUNTIME_ACTIONS[number];
/** The executors an operator may choose: the packaged Niubash rung, or a Git Bash/MSYS executable. */
export declare const BASH_SOURCES: readonly ["niubash", "git"];
export type BashSource = typeof BASH_SOURCES[number];
/** Which shell implementation sits behind a resolved path. */
export type BashEngine = 'niubash' | 'msys' | 'none';
/** Where a resolved Bash came from, mirroring the host's own resolution ladder. */
export type BashSourceKind = 'config' | 'provisioned' | 'bundled' | 'path' | 'well-known' | 'missing' | 'disabled';
/** One resolved Bash: the only shape the page may call "what runs". */
export interface BashResolutionView {
    available: boolean;
    source: BashSourceKind;
    file?: string;
    engine: BashEngine;
    detail: string;
}
/** One mode row's resolution; modes may disagree, so the page must see each. */
export interface ModeBashView extends BashResolutionView {
    id: string;
    enabled: boolean;
    /** Whether this mode publishes ops_bash at all. */
    publishesBash: boolean;
}
/** One receipt-owned installation under `<DSH_HOME>/dsh-ops/shells`. */
export interface ManagedBashView {
    version: string;
    directory: string;
    owned: boolean;
    backend?: 'niubash';
}
export interface RuntimePlan {
    id: string;
    action: RuntimeAction;
    available: boolean;
    details: string[];
    reason?: string;
}
export interface RuntimeSnapshot {
    platform: string;
    /** The single resolution every enabled mode shares; absent when they disagree. */
    bash?: BashResolutionView;
    modes: ModeBashView[];
    /** Why the row was rejected, when it was; every mode view then reports it too. */
    configError?: string;
    /** Detected Git Bash/MSYS executables the operator may pick. */
    git: string[];
    managed: ManagedBashView[];
    powerShell: {
        supported: boolean;
        guidance: string;
        unavailable?: string;
        version?: string;
    };
    companion?: string;
}
/** The operator's choice, resolved by the host before anything is written. */
export interface RuntimeSelection {
    source: BashSource;
    /** The executable the choice resolves to, when the deployment has one. */
    file?: string;
    /** Whether saving means removing the explicit bashPath key (the default rung). */
    clear: boolean;
    engine: Exclude<BashEngine, 'none'>;
    detail: string;
    restriction: string;
}
export interface RuntimeResult {
    status: 'completed' | 'no-update' | 'failed' | 'cancelled' | 'stale' | 'unavailable' | 'busy';
    effectState: 'none' | 'applied' | 'unknown';
    message: string;
    exitCode?: number | null;
}
/** What `select` receives: a source, plus the explicit path for `git`. */
export interface RuntimeSelectionRequest {
    source: BashSource;
    path?: string;
}
export interface RuntimeRemote {
    snapshot(): Promise<RemoteResult<RuntimeSnapshot>>;
    plan(action: RuntimeAction): Promise<RemoteResult<RuntimePlan>>;
    select(selection: RuntimeSelectionRequest): Promise<RemoteResult<RuntimeSelection>>;
    execute(id: string, signal?: AbortSignal): Promise<RemoteResult<RuntimeResult>>;
}
declare module '@deepseek-ai/dsh-typert-protocol' {
    interface TypertRemoteNamespaceMap {
        opsSettings: RuntimeRemote;
    }
}
export declare const parseAction: (value: unknown) => RuntimeAction;
export declare const parseSource: (value: unknown) => BashSource;
/**
 * Validate one selection request. `path` is only meaningful for `git`, so a
 * request that carries it beside `niubash` is refused instead of ignored.
 * @param value - the wire value.
 * @returns the parsed request.
 */
export declare function parseSelection(value: unknown): RuntimeSelectionRequest;
export declare const RUNTIME_DESCRIPTORS: readonly InvocationDescriptor[];
export declare const RUNTIME_REMOTE: Readonly<{
    package: "dsh-ops";
    descriptors: readonly InvocationDescriptor[];
}>;
