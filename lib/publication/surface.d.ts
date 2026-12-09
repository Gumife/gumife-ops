/** DSH 0.2.2 definition readers. Registry diagnostics and step admission stay distinct. */
import type { ResolvedToolSet, ToolRuntime } from '../adapter/dsh/types.js';
/** Read one public definition list without schema cloning or per-name lookups. */
export declare const surfaceOf: (tools: Pick<ToolRuntime, "definitions">, scope?: object, toolSet?: ResolvedToolSet) => string;
/** Omit toolSet only when inspecting registrations rather than a prepared model step. */
export declare const visibleNames: (tools: Pick<ToolRuntime, "definitions">, scope?: object, toolSet?: ResolvedToolSet) => string[];
