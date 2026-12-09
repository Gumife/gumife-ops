export interface NativeShellRuntime {
    file: string;
    env: NodeJS.ProcessEnv;
}
export declare function isNiubashExecutable(file: string): boolean;
export declare function niubashPreparedRoot(env?: NodeJS.ProcessEnv): string;
/** Mount-time selection: synchronous, read-only and content-free, so every mode may ask. */
export declare function selectNiubash(file: string): string;
    rename?: (from: string, to: string) => Promise<void>;
    now?: () => number;
    wait?: (ms: number) => Promise<unknown>;
}): Promise<boolean>;
}): Promise<string>;
/** Command-time runtime for a selected payload. Host workspace labeling must never reach an
 * executable through the workspace or a junction into it, so the prepared root is checked first.
 */
export declare function prepareNiubash(selected: string, inheritedPath: string | undefined, signal: AbortSignal, { workspaceRoot, env }?: {
    workspaceRoot?: string;
    env?: NodeJS.ProcessEnv;
}): Promise<NativeShellRuntime>;
export declare function niubashCandidates(bundleRoot: string, env: NodeJS.ProcessEnv): {
    file: string;
    source: string;
}[];
