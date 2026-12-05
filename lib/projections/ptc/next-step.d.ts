export interface NextStepSurface {
    /** Public tool names the calling step admits. */
    readonly callable: ReadonlySet<string>;
    /** True when the calling scope's sandbox policy forbids every mutation. */
    readonly readOnly: boolean;
}
export declare function continueReading(continuation: string): string | undefined;
export declare const CHANGE_FIRST: string;
export declare function nextStepFor(tool: string, rawArgs: unknown, error: {
    code: string;
    message: string;
    retry: string;
}, data: Record<string, unknown>, surface: NextStepSurface | undefined): string | undefined;
