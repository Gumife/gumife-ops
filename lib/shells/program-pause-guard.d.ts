export declare const PROGRAM_PAUSE_DENY_MS: number;
export declare const PROGRAM_PAUSE_DENIAL: string;
/** Blank out comments and string bodies, keeping length and line breaks. */
export declare function maskProgramSource(code: string): string;
/** Top-level argument list of the call whose opening paren is at open. */
export declare function callArguments(masked: string, open: number): string[] | undefined;
export interface ProgramPauseIssue {
    ms: number;
    what: string;
}
/** The pause a program asks for, when it can be read from source. */
export declare function programPauseIssue(code: string): ProgramPauseIssue | undefined;
export declare function programPauseDenial(code: string): any | null;
export declare function mountProgramPauseDenial(ctx: any, id: string, gate: any): () => void;
