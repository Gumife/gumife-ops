import type { Session } from '@deepseek-ai/dsh-session';
export declare const QUOTE_RULE: string;
export declare const QUOTE_RULE_ID = "dsh-ops:quote-rule";
export declare const QUOTE_RULE_REVISION = "1";
export declare const QUOTE_RULE_PRIORITY = 3310;
export declare const QUOTE_TOOL = "todo_write";
export declare const MIN_QUOTE_CHARS = 2;
/** Quoted spans in one text: the four supported quote pairs, no cross-line spans, de-duplicated. */
export declare const quotedSpans: (text: string) => string[];
/** Whitespace-free, straight-quote form used for comparison. */
export declare const normaliseQuote: (text: unknown) => string;
/** Every text fragment a session has ever put in front of the model. */
export declare const surfaceText: (session: Session) => string;
/** Quotes absent from the history; an empty history disables the check. */
export declare const unfoundQuotes: (texts: string[], history: string) => string[];
export declare const quoteBlock: (spans: string[], tool?: string) => any;
/** A block decision when a todo_write payload quotes words the session never said. */
export declare const quoteCheck: (session: any, args: any) => any | undefined;
export declare const quoteHookDecision: (exec: any, decision: any, agent: any) => any;
export declare function registerQuoteRule(owner: any, agent: any, priority?: number): () => void;
export declare function mountQuoteCheck(ctx: any, agent: any): () => void;
