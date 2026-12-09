export declare class CallBudgetError extends Error {
    readonly code: 'CALL_LIMIT' | 'CANCELLED';
    constructor(code: 'CALL_LIMIT' | 'CANCELLED', message: string);
}
export declare function withCallBudget<T>(owner: object, sessionId: string, signal: AbortSignal | undefined, run: () => Promise<T>): Promise<T>;
