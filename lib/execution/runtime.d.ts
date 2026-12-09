export interface WorkerSelection {
    binaryPath?: string;
}
export interface RuntimeOptions {
    packageRoot?: string;
    env?: NodeJS.ProcessEnv;
    platform?: string;
    arch?: string;
}
export type WorkerResolution = {
    ok: true;
    file: string;
} | {
    ok: false;
    reason: string;
};
export declare const PACKAGE_ROOT: string;
export declare const PLATFORMS: readonly string[];
export declare function workerName(platform?: string): "dsh-ops-worker.exe" | "dsh-ops-worker";
/** Shared receipt check for locally executed and delegated packaged payloads. */
export declare function verifyPackagedWorker(file: string, packageRoot: string, platform: string, arch: string): string;
export declare function resolveWorker(config?: WorkerSelection, { packageRoot, env, platform, arch }?: RuntimeOptions): string;
