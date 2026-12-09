import type { HostBashResult, ShellCall } from './types.js';
/** Canonical/SDK values stay unchanged. Prepared text is attached only to a direct Native call. */
export declare function createJsonDigestProjection(): {
    prepare(value: HostBashResult, exec: ShellCall): Promise<void>;
    projectContent: (exec: Readonly<import("../adapter/dsh/types.js").ToolExecution>, result: Readonly<import("../adapter/dsh/types.js").ToolExecutionResult>) => import("@deepseek-ai/dsh-llm").ContentBlock[] | undefined;
};
