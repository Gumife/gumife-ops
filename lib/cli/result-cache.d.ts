/**
 * `dsh-ops result-cache`: report and reclaim result-cache roots under the temp directory.
 *
 * The collector is the same bounded sweep the plugin runs at start-up and shutdown, so the
 * command cannot disagree with the product about what is reclaimable. `status` never removes
 * anything; `reclaim` is a dry run until `--apply` is passed, mirroring `bash-runtime clean-cache`.
 *
 * @module dsh-ops/cli/result-cache
 */
import { DEFAULT_RESULT_CACHE } from '../config.js';
/** Options accepted by the result-cache command. */
export interface ResultCacheCommandOptions {
    /** Perform the planned removals; without it `reclaim` is a dry run. */
    apply?: boolean;
    /** Report what would be removed without removing anything; a global flag this command honours like every other reclaimer. */
    dryRun?: boolean;
    /** Confirms every OPS host and Bash job are stopped; required alongside `apply`. */
    allHostsStopped?: boolean;
    /** Print the machine-readable report instead of the human summary. */
    json?: boolean;
    /** A JSON file holding the `dsh-ops` row config, as `dsh-ops ladder --config` accepts one. */
    configFile?: string;
}
/**
 * Whether this invocation may remove roots.
 *
 * `--dry-run` is a global flag every command accepts, and every other reclaimer in this CLI
 * honours it (`bash-runtime`, `install`, `provision-shells`, `uninstall`, `upgrade-host-pwsh`,
 * `cache`). Reading only `--apply` here made `reclaim --apply --dry-run` delete for real.
 * @param action - the subcommand.
 * @param options - the parsed flags.
 * @returns whether roots may be removed.
 */
export declare const reclaimApplied: (action: string, options?: ResultCacheCommandOptions) => boolean;
/**
 * The exit code for one report.
 *
 * Both output shapes have to answer the same question: an automated caller reads the exit code,
 * not the JSON body, so a failed removal that exits 0 looks like success.
 * @param report - the sweep report.
 * @returns 0 when nothing failed, 1 otherwise.
 */
export declare const exitCodeFor: (report: {
    errors: string[];
}) => number;
/**
 * Run one result-cache command.
 * @param action - `status` or `reclaim`.
 * @param options - apply/json/config-file inputs.
 * @returns the process exit code.
 */
export declare function commandResultCache(action?: string, options?: ResultCacheCommandOptions): number;
export { DEFAULT_RESULT_CACHE };
