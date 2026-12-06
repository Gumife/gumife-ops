import path from 'node:path';
import { dshHome } from '../paths.js';
import { readUsage, summarizeUsage, usagePath } from '../kernel/tool-usage.js';
/**
 * Print the local tool-usage ledger: counts and characters per API.
 *
 * Deliberately no token or money column: this plugin has no token meter, so any
 * such figure would be an estimate dressed as a measurement.
 */
export function commandUsage({ json = false, home = dshHome() } = {}) {
    const file = usagePath(home);
    const rows = readUsage(file);
    const summary = summarizeUsage(rows);
    if (json) {
        console.log(JSON.stringify({ file, ...summary }, null, 2));
        return 0;
    }
    if (summary.calls === 0) {
        console.log('dsh-ops usage: no tool calls recorded yet (' + file + ').');
        return 0;
    }
    console.log(['api', 'calls', 'ok', 'partial', 'fail', 'repeat', 'outChars', 'inChars'].join('\t'));
    for (const row of summary.apis)
        console.log([row.api, row.calls, row.ok, row.partial, row.failed, row.repeats, row.outChars, row.inChars].join('\t'));
    console.log('');
    console.log('dsh-ops usage: ' + path.relative(path.dirname(path.dirname(file)), file) + ' — counts and characters only; this plugin has no token meter.');
    return 0;
}
