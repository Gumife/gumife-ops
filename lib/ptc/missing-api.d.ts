export declare const REPLACED_HOST_TOOLS: Readonly<{
    read: string;
    read_file: string;
    write: string;
    edit: string;
    ls: string;
    list: string;
}>;
export declare const LOADER_NAME = "load_sdk";
/** The tool name a failed program died on, or undefined when the text carries no such failure. */
export declare const missingApiName: (text: unknown) => string | undefined;
/** The raw names one program asked the loader for; empty when it loads nothing. */
export declare const loadedInProgram: (code: unknown) => string[];
/** The text a result would carry to the model: every text block, plus the error message. */
export declare const resultText: (result: any) => string;
/** What to tell the model about the name its program failed on; undefined when it is not ours. */
export declare function missingApiNotice(options: {
    text?: unknown;
    code?: unknown;
    known?: Set<string> | string[];
    resident?: Set<string> | string[];
} | undefined): { api: string; kind: 'replaced' | 'unloaded' | 'late'; name: string; text: string } | undefined;
/** Append the notice to a post-execute decision without replacing the failure itself. */
export declare const withNotice: (decision: any, notice: unknown, result: any) => any;
