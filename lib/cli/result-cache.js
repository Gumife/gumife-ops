/**
 * `dsh-ops result-cache`: report and reclaim result-cache roots under the temp directory.
 *
 * The collector is the same bounded sweep the plugin runs at start-up and shutdown, so the
 * command cannot disagree with the product about what is reclaimable. `status` never removes
 * anything; `reclaim` is a dry run until `--apply` is passed, mirroring `bash-runtime clean-cache`.
 *
 * @module dsh-ops/cli/result-cache
 */
import { DEFAULT_RESULT_CACHE, resolveConfig } from '../config.js';
import { resolveMergedConfig } from '../settings/merged.js';
import { forgetLegacyCleanupRoots, runResultCacheGc } from '../kernel/result-cache-gc.js';
import { listPendingCleanup } from '../kernel/result-cleanup-registry.js';
import { readRowConfig } from './report.js';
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
export const reclaimApplied = (action, options = {}) => action === 'reclaim' && options.apply === true && options.dryRun !== true;
/**
 * The exit code for one report.
 *
 * Both output shapes have to answer the same question: an automated caller reads the exit code,
 * not the JSON body, so a failed removal that exits 0 looks like success.
 * @param report - the sweep report.
 * @returns 0 when nothing failed, 1 otherwise.
 */
export const exitCodeFor = (report) => (report.errors.length === 0 ? 0 : 1);
/** Read the retention budget the row would use; a missing config file means the shipped defaults. */
function readBudget(configFile) {
    if (configFile === undefined)
        return resolveConfig({}).resultCache;
    const raw = readRowConfig(configFile);
    // Saved profiles store the merged row shape; a flat row config is still accepted so an
    // operator does not have to rewrite a fixture just to preview the budget.
    try {
        return resolveMergedConfig(raw).resultCache.config;
    }
    catch {
        return resolveConfig(raw).resultCache;
    }
}
function megabytes(bytes) {
    return `${(bytes / 1048576).toFixed(2)} MiB`;
}
function age(ageMs) {
    const hours = ageMs / 3_600_000;
    return hours >= 24 ? `${(hours / 24).toFixed(1)} d` : hours >= 1 ? `${hours.toFixed(1)} h` : `${Math.round(ageMs / 60_000)} min`;
}
function printReport(report, action, applied) {
    const states = report.states;
    console.log(`Result cache: ${report.dir}`);
    console.log(`  roots:       ${report.roots} (${megabytes(report.totalBytes)})`);
    console.log(`  states:      empty ${states.empty}, lock-only ${states['lock-only']}, data ${states.data}, unknown ${states.unknown}, live ${states.live}`);
    console.log(`  pending:     ${report.pending} recorded by a previous failed cleanup`);
    if (report.settled > 0)
        console.log(`  settled:     ${report.settled} of those named a root that was already empty or gone`);
    if (report.legacy > 0)
        console.log(`  legacy:      ${report.legacy} name a granted temp directory, not a cache root — this sweep can never`
            + ' clean or forget them; run `dsh-ops result-cache forget-legacy --yes` to drop the records (nothing on disk is deleted)');
    console.log(`  reclaimable: ${report.reclaimable} (${megabytes(report.reclaimableBytes)})`);
    if (report.details.length > 0 && report.reclaimable > 0) {
        console.log('Reclaimable roots:');
        for (const entry of report.details.filter(item => item.reclaimable).slice(0, 50)) {
            console.log(`  ${entry.name}  ${entry.state}  ${megabytes(entry.bytes)}  age ${age(entry.ageMs)}${entry.pending ? '  pending' : ''}`);
        }
    }
    const skipped = report.details.filter(item => !item.reclaimable && item.reason !== undefined).slice(0, 10);
    if (skipped.length > 0) {
        console.log('Retained roots (first few):');
        for (const entry of skipped)
            console.log(`  ${entry.name}  ${entry.state}  ${megabytes(entry.bytes)}  ${entry.reason}`);
    }
    for (const error of report.errors)
        console.error(`dsh-ops: ${error}`);
    if (applied) {
        console.log(`removed: ${report.removed} (${megabytes(report.removedBytes)}), retained: ${report.retained}, took ${report.durationMs} ms`);
    }
    else if (action === 'reclaim') {
        console.log('Preview only: no root was removed. Stop every OPS host, then pass --apply --all-hosts-stopped to reclaim the listed roots.');
    }
    else {
        console.log('Status only: no root was removed. To reclaim, stop every OPS host, then run `dsh-ops result-cache reclaim --apply --all-hosts-stopped`.');
    }
}
/**
 * Run one result-cache command.
 * @param action - `status` or `reclaim`.
 * @param options - apply/json/config-file inputs.
 * @returns the process exit code.
 */
export function commandResultCache(action = 'status', options = {}) {
    if (action === 'forget-legacy') {
        // Bookkeeping only: every file under those directories belongs to whoever was granted the
        // temp directory, so this drops records and deletes nothing on disk.
        if (options.yes !== true) {
            console.error('dsh-ops: forget-legacy drops pending records whose root is a granted temp directory. It deletes nothing on disk. Re-run with --yes to drop them.');
            return 2;
        }
        const dropped = forgetLegacyCleanupRoots();
        if (options.json === true)
            process.stdout.write(`${JSON.stringify({ action, ...dropped }, null, 2)}\n`);
        else
            console.log(`Legacy pending records: ${dropped.inspected} inspected, ${dropped.forgotten} forgotten, ${dropped.kept} kept, ${dropped.failed} could not be removed. Nothing on disk was deleted.`);
        return dropped.failed === 0 ? 0 : 1;
    }
    if (action !== 'status' && action !== 'reclaim')
        throw new Error('Expected result-cache status, reclaim or forget-legacy.');
    const budget = readBudget(options.configFile);
    const applied = reclaimApplied(action, options);
    // Reclaiming a lock-only root unlinks a lock another host may still hold, so this command takes
    // the same stopping assertion every other cache reclaimer takes. Preview needs no assertion.
    if (applied && options.allHostsStopped !== true) {
        console.error('dsh-ops: stop every OPS host and Bash job, then confirm with --apply --all-hosts-stopped. No result-cache root was changed.');
        return 2;
    }
    const report = runResultCacheGc({ budget, apply: applied, scope: 'all', writersStopped: options.allHostsStopped === true });
    const records = listPendingCleanup();
    if (options.json === true) {
        process.stdout.write(`${JSON.stringify({ action, applied, budget, ...report, pendingRecords: records.map(record => ({ root: record.root, attempts: record.attempts, lastReason: record.lastReason })) }, null, 2)}\n`);
        return exitCodeFor(report);
    }
    printReport(report, action, applied);
    if (report.overBudget) {
        console.log('Aggregate budget exceeded: data-bearing roots are reported as blocked. This command never deletes them; the authorized session purge reclaims them.');
    }
    if (budget.maxRoots === 0 && budget.maxTotalBytes === 0) {
        console.log('Aggregate budgets are 0: only roots whose cache data is already gone are reclaimed; data-bearing roots need the authorized purge path.');
    }
    if (budget.sweepEnabled !== true)
        console.log('resultCache.sweepEnabled is false: nothing can be removed until it is enabled.');
    return exitCodeFor(report);
}
export { DEFAULT_RESULT_CACHE };
