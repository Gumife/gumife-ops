/** Where the publication sink writes, or undefined when it is switched off. */
export declare function publicationTarget(env?: Record<string, string | undefined>): string | undefined;
export declare function sessionIdOf(agent: unknown): string | undefined;
export type PublicationKind = 'skip' | 'publish' | 'withdraw' | 'probe-miss' | 'error';
export type PublicationLayer = 'shell' | 'ptc' | 'native' | 'replace' | 'deny' | 'discovery' | 'execution' | 'kernel' | 'ui' | 'config' | 'prompt';
export type PublicationReason = 'no-match' | 'dispatch-mismatch' | 'grant-absent' | 'admission-denied' | 'probe-miss' | 'worker-absent' | 'attach-failed' | 'cleanup-failed' | 'cancelled' | 'job-admission' | 'declined' | 'duplicate' | 'save-failed' | 'delivery-failed' | 'config-invalid' | 'other';
export interface PublicationRecord {
    kind: PublicationKind;
    layer: PublicationLayer;
    site?: string;
    session?: string;
    generation?: number;
    published?: boolean;
    probe?: boolean;
    action?: string;
    reason?: PublicationReason;
    tools?: number;
}
export interface PublicationLog {
    readonly path: string | undefined;
    record(fields: PublicationRecord): boolean;
}
export declare function createPublicationLog(options?: {
    env?: Record<string, string | undefined>;
    target?: string;
    limit?: number;
    write?: (line: string) => void;
}): PublicationLog;
export declare const publicationRecord: (fields: PublicationRecord) => boolean;
export declare const publicationLogPath: string | undefined;
export declare const PUBLICATION_LOG_ENV: string;
export declare const LEGACY_PUBLICATION_LOG_ENV: string;
export declare const PUBLICATION_LOG_LIMIT: number;
export declare const LAYERS: readonly PublicationLayer[];
export declare const REASONS: readonly PublicationReason[];
