type Label = 'unlabeled' | 'untrusted' | 'low' | 'medium' | 'high' | 'system' | 'other' | 'unknown';
interface IntegrityEntry {
    path: string;
    role: 'image' | 'ancestor';
    label: Label;
    rid: number | null;
    reason?: string;
}
export interface IntegrityReport {
    status: 'complete' | 'partial' | 'not-applicable';
    entries: IntegrityEntry[];
    warnings: string[];
}
export declare function bashIntegrityReport(file?: string): IntegrityReport;
export {};
