/**
 * Turn a detection result into a decision, using operator configuration.
 *
 * WHY THE FORWARDER IS CONFIGURATION, NOT CODE
 *
 * A guard that hardcodes one downloader is only useful on the machine it was
 * written for. The plugin therefore never names a downloader: the operator
 * supplies a command template, and every part of the refusal text is derived
 * from it. With no template configured the guard stays out of the way
 * entirely — a default that refuses work the operator never asked to change
 * would be worse than the slow download it prevents.
 *
 * @module dsh-ops/download-guard/policy
 */
import type { DownloadHit } from './detect.js';
/**
 * One configured forwarder.
 *
 * `template` is the whole command, with `{url}` and `{file}` replaced by the
 * detected values. A template is used verbatim otherwise, so it can carry any
 * flags the operator's downloader needs.
 */
export interface ForwarderConfig {
    /** The command to suggest, containing `{url}` and optionally `{file}`. */
    template: string;
    /** Syntax of the configured alternative, independent of the original tool. */
    shell?: 'bash' | 'pwsh';
}
/** What the guard decided for one call. */
export type DownloadDecision = {
    kind: 'allow';
} | {
    kind: 'deny';
    reason: string;
    info: {
        name: string;
        code: string;
    };
};
/**
 * Decide what to do with one inspected call.
 *
 * @param hit - the detection result, when the command looks like a download.
 * @param config - the operator's forwarder configuration, when configured.
 * @param command - the original command text.
 * @returns the decision.
 */
export declare function decideDownload(hit: DownloadHit | undefined, config: ForwarderConfig | undefined, command: string): DownloadDecision;
