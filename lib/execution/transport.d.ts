/** Bounded worker transport shared by fixed-file and confined execution policies. */
import type { SubprocessRuntime } from '../adapter/dsh/types.js';
export interface WorkerExchange {
    exitCode: number | null;
    interrupted: boolean;
    readers: boolean;
    lossy: boolean;
    /** The stderr collector clipped this stream; the answer itself may still be intact. */
    stderrLossy?: boolean;
    /** The overflowed stderr was spilled whole to this file; present only when the whole stream reached disk. */
    stderrSpillPath?: string;
    stderr: string;
    value?: Record<string, unknown>;
    invalid?: 'json' | 'shape';
}
export declare function exchange(subprocess: SubprocessRuntime, spec: Parameters<SubprocessRuntime['spawn']>[0], started?: () => void): Promise<WorkerExchange>;
