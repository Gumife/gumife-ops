import type { ToolDefinition } from '../../adapter/dsh/types.js';
import type { ParameterSchema } from '../../capabilities/types.js';
export declare const DISCOVERY_RAW_NAME: 'discover_tool';
export declare const DISCOVERY_DESCRIPTION: string;
export declare const DISCOVERY_PARAMETERS: ParameterSchema;
export declare const DISCOVERY_OUTPUT: import('../../adapter/dsh/types.js').JsonSchemaNode;
export declare function discoveryDefinition(execute: ToolDefinition['execute']): ToolDefinition;
export declare function requestedIndexQuery(args: unknown): { query: string; limit: number } | undefined;
