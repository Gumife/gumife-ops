/**
 * Build the row's internal/update handler.
 */
export declare function createHotRowHook(options: {
    isHot: (next: unknown) => boolean;
    adopt: (next: unknown) => { ok: boolean; reason?: string };
    accept: (next: unknown) => void;
    log?: (message: string) => void;
}): (next: unknown, proceed?: () => unknown) => void | Promise<void>;
