import type { ToolDefinition } from '../../adapter/dsh/types.js';
export declare function toolInfoDefinition(execute: ToolDefinition['execute']): ToolDefinition;
export declare function requestedToolInfoId(args: unknown): string | undefined;
