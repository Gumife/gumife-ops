/**
 * `dsh-ops uninstall`: report and remove what this plugin (and older versions
 * of it) installed outside the profile, without touching the profile install
 * itself.
 *
 * Split out of `bin/dsh-ops.mjs`; the command's argv surface, output and exit
 * codes are unchanged.
 *
 * @module dsh-ops/cli/uninstall
 */
import fs from 'node:fs';
import { errorMessage } from '../shells/types.js';
import path from 'node:path';
import { fastctxDataDir, managedDir } from './report.js';
import { unsealDirectorySync } from '../niubash/seal.js';
/**
 * Render a byte count for a human report.
 * @param {number} bytes - the size.
 * @returns {string} the size in the largest unit that keeps it readable.
 */
export function formatBytes(bytes) {
    if (bytes < 1024)
        return `${bytes} B`;
    const units = ['kB', 'MB', 'GB', 'TB'];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
/**
 * List one directory without throwing.
 *
 * A listing this process may not read is a fact about the deployment, not a
 * reason to lose the whole report: a locked-down state directory would otherwise
 * abort `uninstall` before it says what it can and cannot remove.
 * @param {string} dir - the directory to list.
 * @returns {{entries: import('node:fs').Dirent[], error?: unknown}} entries, or why there are none.
 */
export function listDirectory(dir) {
    try {
        return { entries: fs.readdirSync(dir, { withFileTypes: true }) };
    }
    catch (error) {
        return { entries: [], error };
    }
}
/**
 * Measure a file or directory without following symbolic links out of the tree:
 * an unreadable entry reports what could be read — zero when nothing could —
 * rather than failing the report.
 * @param {string} entry - the path to measure.
 * @returns {number} the byte count.
 */
export function measure(entry) {
    let stat;
    try {
        stat = fs.lstatSync(entry);
    }
    catch {
        return 0;
    }
    if (!stat.isDirectory())
        return stat.size;
    let total = 0;
    for (const child of listDirectory(entry).entries) {
        total += measure(path.join(entry, child.name));
    }
    return total;
}
/**
 * Describe the top-level entries of a directory, for reporting what a removal
 * would take with it.
 * @param {string} dir - the directory.
 * @returns {{rows: {name: string, bytes: number}[], error?: unknown}} one row per entry, directories
 *   first, and the reason the list is empty when it could not be read.
 */
export function contentsOf(dir) {
    const { entries, error } = listDirectory(dir);
    const rows = entries.map((entry) => ({
        name: entry.isDirectory() ? `${entry.name}${path.sep}` : entry.name,
        bytes: measure(path.join(dir, entry.name)),
    }));
    rows.sort((left, right) => {
        const leftDir = left.name.endsWith(path.sep);
        const rightDir = right.name.endsWith(path.sep);
        return leftDir === rightDir ? left.name.localeCompare(right.name) : leftDir ? -1 : 1;
    });
    return { rows, error };
}
/**
 * Whether a path is a directory, absent, or present but unreadable.
 *
 * `existsSync` answers "no" for EACCES as well as for absence, so using it here turned an
 * existing directory into "nothing to remove": `--yes` left it in place and exited 0.
 * @param target - the path to describe.
 * @returns the kind, plus the error when it could not be read.
 */
export function presenceOf(target) {
    try {
        return fs.statSync(target).isDirectory() ? { kind: 'directory' } : { kind: 'other' };
    }
    catch (error) {
        const code = error?.code;
        return code === 'ENOENT' || code === 'ENOTDIR'
            ? { kind: 'missing' }
            : { kind: 'unreadable', error };
    }
}
/**
 * Report one directory and its contents under a section heading.
 * @param {string} label - the section heading.
 * @param {string} dir - the directory to describe.
 * @returns {{missing: boolean, rows: {name: string, bytes: number}[], bytes: number, unreadable?: boolean}} the report.
 */
export function reportDirectory(label, dir) {
    console.log(`\n${label}`);
    console.log(`  directory: ${dir}`);
    const presence = presenceOf(dir);
    if (presence.kind === 'missing') {
        console.log('  contents:  (does not exist)');
        return { missing: true, rows: [], bytes: 0 };
    }
    if (presence.kind === 'other') {
        console.log('  contents:  (not a directory)');
        return { missing: true, rows: [], bytes: 0 };
    }
    if (presence.kind === 'unreadable') {
        // Present, and this process cannot read it. Counting it as absent would skip the removal
        // an operator asked for and report success.
        console.log(`  contents:  (not readable: ${errorMessage(presence.error)})`);
        return { missing: false, rows: [], bytes: 0, unreadable: true };
    }
    const { rows, error } = contentsOf(dir);
    const bytes = rows.reduce((total, row) => total + row.bytes, 0);
    // An unreadable directory is not an empty one; saying "empty" would claim a fact
    // this process could not check.
    console.log(error === undefined
        ? rows.length === 0
            ? '  contents:  (empty)'
            : `  contents:  ${rows.map((row) => `${row.name} (${formatBytes(row.bytes)})`).join(', ')}`
        : `  contents:  (not readable: ${errorMessage(error)})`);
    console.log(error === undefined
        ? `  total:     ${formatBytes(bytes)}`
        : '  total:     at least ' + formatBytes(bytes) + ' in the entries that could be read');
    return { missing: false, rows, bytes, ...(error === undefined ? {} : { unreadable: true }) };
}
/**
 * `uninstall`: remove what this plugin (and older versions of it) installed
 * outside the profile, and report the state it does not own.
 *
 * Removing the plugin itself is a profile operation — `dsh plugin --profile
 * <profile> remove dsh-ops`, or the `plugin_manager` `remove_bundle` tool — and
 * stays outside this command. What is inside: `<DSH_HOME>/dsh-ops` (provisioned
 * shells, and the FastCtx runtime older versions provisioned), and, only on
 * request, the leftover `~/.fastctx` state of the removed background component.
 *
 * Nothing is deleted without `--yes`, so a bare invocation is the report.
 *
 * @param {object} options - uninstall inputs.
 * @param {boolean} options.yes - perform the removals instead of reporting them.
 * @param {boolean} options.purgeFastctx - also remove FastCtx's own state directory.
 * @param {boolean} options.dryRun - report only, whatever `yes` says.
 * @returns {number} the exit code: 0 when the requested state is gone or absent, 1 when a removal failed.
 */
export function commandUninstall({ yes, purgeFastctx, dryRun }) {
    const removing = yes && !dryRun;
    console.log(`dsh-ops uninstall — ${removing ? 'removing' : 'report only (dry run; pass --yes to delete)'}`);
    const managed = managedDir();
    const managedReport = reportDirectory(`managed files (<DSH_HOME>/dsh-ops)`, managed);
    if (managedReport.missing) {
        console.log('  action:    nothing to remove');
    }
    else if (!removing) {
        console.log(managedReport.unreadable
            ? '  action:    would remove this directory; its full size is unknown'
            : `  action:    would remove this directory and its ${formatBytes(managedReport.bytes)}`);
    }
    else {
        try {
            unsealDirectorySync(managed);
            fs.rmSync(managed, { recursive: true, force: true });
            console.log('  action:    removed');
        }
        catch (error) {
            console.error(`  action:    FAILED to remove ${managed}: ${errorMessage(error)}`);
            return 1;
        }
    }
    const fastctx = fastctxDataDir();
    const fastctxReport = reportDirectory("FastCtx user data (not owned by this plugin; left over from the removed background component)", fastctx);
    if (fastctxReport.missing) {
        console.log('  action:    nothing to remove');
    }
    else if (!purgeFastctx) {
        console.log('  action:    kept (pass --yes --purge-fastctx to remove it as well)');
    }
    else if (!removing) {
        console.log(fastctxReport.unreadable
            ? '  action:    would remove this directory; its full size is unknown'
            : `  action:    would remove this directory and its ${formatBytes(fastctxReport.bytes)}`);
    }
    else {
        try {
            fs.rmSync(fastctx, { recursive: true, force: true });
            console.log('  action:    removed');
        }
        catch (error) {
            console.error(`  action:    FAILED to remove ${fastctx}: ${errorMessage(error)}`);
            return 1;
        }
    }
    console.log('\nplugin installation (not handled by this command)');
    console.log('  action:    remove the plugin itself with `dsh plugin --profile <profile> remove dsh-ops`,');
    console.log('             or the plugin_manager `remove_bundle` tool; this command only removes the');
    console.log('             runtime and state the plugin wrote outside the profile.');
    return 0;
}
