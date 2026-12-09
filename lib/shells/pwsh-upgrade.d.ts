export interface PwshUpgradePlan {
    supported: boolean;
    file?: string;
    args: readonly string[];
    guidance: string;
    unavailable?: string;
}
export interface UpgradeProcessResult {
    started: boolean;
    exitCode: number | null;
    signal: string | null;
    error?: string;
}
export type UpgradeRunner = (plan: PwshUpgradePlan & {
    file: string;
}, signal?: AbortSignal) => Promise<UpgradeProcessResult>;
export interface PwshUpgradeResult {
    status: 'preview' | 'unavailable' | 'completed' | 'no-update' | 'failed' | 'cancelled';
    effectState: 'none' | 'applied' | 'unknown';
    plan: PwshUpgradePlan;
    exitCode?: number | null;
    signal?: string | null;
    error?: string;
}
/** Use an absolute executable, never a command shell or a relative PATH entry. */
export declare function hostPwshUpgradePlan({ platform, env }?: {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
}): PwshUpgradePlan;
/** The default probe: one bounded synchronous spawn per candidate. */
export declare function probePwshVersion(candidates: string[]): string | undefined;
export declare function hostPwshVersion(options?: {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    now?: () => number;
    probe?: (candidates: string[]) => string | undefined;
}): string | undefined;
/** Cancellation stops the runner; an already-started installer may have effects and is never called rolled back. */
export declare function upgradeHostPwsh({ execute, dryRun, signal, runner, platform, env }?: {
    execute?: boolean;
    dryRun?: boolean;
    signal?: AbortSignal;
    runner?: UpgradeRunner;
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
}): Promise<PwshUpgradeResult>;
