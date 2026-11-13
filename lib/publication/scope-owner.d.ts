/** The agent's scoped context outlives all publication consumer leases. */
import type { Agent } from '../adapter/dsh/types.js';
import type { FileToolName } from '../capabilities/registry.js';
export declare function acquirePtcFile(agent: Agent, api: FileToolName): Promise<PublicationLease>;
import type { NativeRuntimeConfig } from '../projections/native/runtime.js';
import type { PublicationLease } from './registrar.js';
export declare const SHARED_FILE_APIS: readonly ["inspect_local_file", "replace", "write_file", "edit_file", "copy", "move", "remove", "stat", "grep", "glob", "read_files", "diff", "read_table", "read_docx", "read_pdf", "result"];
export declare function isSharedFileApi(api: string): api is typeof SHARED_FILE_APIS[number];
type SharedApi = typeof SHARED_FILE_APIS[number];
export declare function acquireSharedFile(agent: Agent, api: SharedApi, config: NativeRuntimeConfig): Promise<PublicationLease>;
export {};
