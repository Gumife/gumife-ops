export interface FoldRange {
    startSeq: number;
    endSeq: number;
}
export interface FoldState {
    folded: boolean;
    ranges: FoldRange[];
    queryMs: number;
}
/** Closed interval test: seq inside any range. */
export declare const coversSeq: (ranges: FoldRange[], seq: unknown) => boolean;
/** Active block ranges for a session, read once per cache window from the compression store. */
export declare const activeRanges: (sessionId: string, now?: number) => FoldRange[];
export declare const foldState: (sessionId: string, seq: unknown, now?: number) => FoldState;
export declare const lessonFoldedAway: (sessionId: string, seq: unknown, now?: number) => boolean;
