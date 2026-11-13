import type { ApiName } from '../../ptc/config.js';
/** Already-loaded APIs remain described by the host's actual typed SDK. */
export declare function renderSdkDirectory(allowed: readonly ApiName[], callable: ReadonlySet<string>): string;
