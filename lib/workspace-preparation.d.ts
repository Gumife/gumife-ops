import type { Context } from './adapter/dsh/types.js';
import type { SandboxExecutionPolicy } from './adapter/dsh/types.js';
import type { SpawnOptionsWithStdioTuple, StdioNull, StdioPipe } from 'node:child_process';
export declare function prepareWorkspace(policy: Pick<SandboxExecutionPolicy, 'mode' | 'workspaceRoot'> | undefined, { platform, run }?: {
    platform?: NodeJS.Platform;
    run?: (root: string) => void | Promise<void>;
}): Promise<void>;
    script?: string;
}): string | undefined;
};
    args: string[];
    options: SpawnOptionsWithStdioTuple<StdioNull, StdioPipe, StdioPipe>;
};
    args?: string[];
    timeoutMs?: number;
}): Promise<void>;
export declare function mountWorkspacePreparation(root: Context): void;
