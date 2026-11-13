import type { DiscoverableName } from './config.js';
import type { Provider } from './providers.js';
export declare function searchCapabilities(query: string, builtins: readonly DiscoverableName[], providers: readonly Provider[], maximum: number): {
    builtins: ("replace" | "diff" | "grep" | "stat" | "copy" | "remove" | "read_pdf" | "read_docx" | "read_table" | "inspect_local_file" | "result" | "glob" | "write_file" | "edit_file" | "move")[];
    providers: Provider[];
};
