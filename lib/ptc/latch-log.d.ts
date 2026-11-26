export declare const LATCH_LOG_ENV = "DSH_OPS_LATCH_LOG";
export declare const LATCH_LOG_LIMIT: number;
export type LatchKind = 'teach' | 'latch' | 'reteach' | 'fold' | 'skip';
export interface LatchFields {
    kind: LatchKind;
    session?: string;
    seq?: number;
    folded?: boolean;
    ranges?: unknown;
    queryMs?: number;
    reason?: string;
    [key: string]: unknown;
}
export interface LatchLog {
    record(fields: LatchFields): boolean;
    path: string | undefined;
}
/** The sink path, or undefined when logging is turned off by env. */
export declare const latchTarget: (env?: Record<string, string | undefined>) => string | undefined;
export declare function createLatchLog(options?: { target?: string; env?: Record<string, string | undefined>; limit?: number; write?: (line: string) => void }): LatchLog;
export declare const latchRecord: (fields: LatchFields) => boolean;
export declare const latchLogPath: string | undefined;
