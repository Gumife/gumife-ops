/**
 * Whether one file-tool call can change user data.
 * @module dsh-ops/execution/call-effects
 */
/**
 * @param tool - the file-tool name.
 * @param args - the validated arguments.
 * @returns whether the call may have changed user data.
 */
export declare function callMutates(tool: string, args?: Record<string, unknown>): boolean;
