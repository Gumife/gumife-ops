export declare const WORKER_TIMEOUT_MS = 30000;
/** Hard ceiling for an operator-configured worker budget; the envelope clamps to it. */
export declare const MAX_WORKER_TIMEOUT_MS = 600000;
export declare const WORKER_OUTPUT_BYTES: number;
/** The file-system calls index-cache preparation needs; injectable for tests. */
export interface IndexCacheFs {
    mkdir(path: string, options: {
        recursive: true;
        mode: number;
    }): void;
    chmod(path: string, mode: number): void;
    lstat(path: string): {
        isDirectory(): boolean;
        isSymbolicLink(): boolean;
    };
    realpath(path: string): string;
}
    home?: string;
    fs?: IndexCacheFs;
}): string | null;
export declare function indexCacheRequest(options?: {
    enabled: boolean;
    home?: string;
    fs?: IndexCacheFs;
}): {
    cache_dir?: string;
};
export interface WorkerStorage {
    root: string;
    authorityId: string;
    allowedTools: string[];
    windowsWriteSid?: string;
}
export declare function workerEnvelope(component: 'file' | 'ptc', request: Record<string, unknown>, timeoutMs?: number | null, storage?: WorkerStorage): {
    storage?: WorkerStorage | undefined;
    version: number;
    requestId: `${string}-${string}-${string}-${string}-${string}`;
    component: "file" | "ptc";
    budget: {
        timeoutMs: number;
        maxBytes: number;
    };
    request: Record<string, unknown>;
};
