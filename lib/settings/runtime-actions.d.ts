import type { TypertGatewayBinding } from '../adapter/dsh/types.js';
import type { UpgradeProcessResult } from '../shells/pwsh-upgrade.js';
import type { RuntimeAction, RuntimePlan, RuntimeResult, RuntimeSnapshot, RuntimeSelection, RuntimeSelectionRequest } from './runtime-contract.js';
export type RuntimeProcessRunner = (argv: readonly string[], signal: AbortSignal) => Promise<UpgradeProcessResult>;
export interface RuntimeActionOptions {
    run: RuntimeProcessRunner;
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    arch?: string;
    now?: () => number;
    /** The composed row configuration the mounted fiber owns, for the shell resolutions. */
    config?: () => unknown;
}
export declare class RuntimeActions {
    readonly typertRemote: TypertGatewayBinding<this>;
    private readonly options;
    private readonly plans;
    private readonly lifetime;
    private busy;
    private readonly active;
    constructor(options: RuntimeActionOptions);
    snapshot(): RuntimeSnapshot;
    /**
     * Every mode's own resolution, resolved from the same row config the fiber mounted.
     * A mode that cannot be resolved reports why instead of borrowing another's answer.
     * @returns one view per built-in mode, in page order.
     */
    private modeViews;
    select(request: RuntimeSelectionRequest): RuntimeSelection;
    private preview;
    plan(action: RuntimeAction): RuntimePlan;
    execute(id: string, signal: AbortSignal): Promise<RuntimeResult>;
    private executePlan;
    dispose(): Promise<void>;
}
