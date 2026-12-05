import type { ApiName } from '../capabilities/registry.js';
export type IndexedToolSource = 'ops' | 'user';
export interface IndexedTool {
    id: string;
    name: string;
    description: string;
    executor: ApiName;
    /** Where the entry came from; only 'ops' entries may enter the system prompt. */
    source: IndexedToolSource;
}
export interface ToolIndex { entries: readonly IndexedTool[]; sourceCount: number }
export declare const INDEXED_TOOL_ID: RegExp;
export declare function isIndexedToolId(value: unknown): value is string;
export declare function parseToolIndex(value: unknown, label: string, origin?: IndexedToolSource): IndexedTool[];
export declare function loadToolIndex(config?: { userFile?: string; onUserError?: (reason: string) => void }): ToolIndex;
export declare function searchToolIndex(index: { entries: readonly IndexedTool[] }, query: string, limit?: number): IndexedTool[];
