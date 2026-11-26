import type { PublicationRecord } from '../publication/publication-ledger.js';
/** The step-tail provider id and revision the failure notice publishes under. */
export declare const CONFIG_FAILURE_ID: string;
export declare const CONFIG_FAILURE_REVISION: string;
/** The first line of a rejected configuration's reason, clipped to what a notice may carry. */
export declare function configFailureReason(error: unknown): string;
/** The notice a session receives when the row could not mount its tools. */
export declare function configFailureText(error: unknown): string;
/** Record the rejected configuration in the publication ledger; returns the notice text. */
export declare function recordConfigFailure(error: unknown, record?: (fields: PublicationRecord) => boolean): string;
/** Whether the session's own surface already carries the notice. */
export declare function configNoticeLanded(session: unknown, id?: string): boolean;
export interface ConfigFailureHost {
    plugin: (module: { name: string; apply: (ctx: ConfigFailureContext) => void }) => unknown;
}
export interface ConfigFailureContext {
    on: (event: string, listener: (payload: { agent: ConfigFailureAgent }) => void) => unknown;
    get: (service: string) => { list: () => ConfigFailureAgent[] } | undefined;
}
export interface ConfigFailureAgent {
    session: unknown;
}
/** Mount the notice-only fiber that replaces the rejected row. */
export declare function mountConfigFailureNotice(root: ConfigFailureHost, error: unknown, deps?: {
    registerStepTailProvider?: (owner: unknown, agent: unknown, options: { id: string; revision: string; provide: () => string | undefined }) => unknown;
}): void;
