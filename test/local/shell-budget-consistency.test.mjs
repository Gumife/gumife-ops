// L5/L6/L7/L8/L9: the shell budget and the cache reclaim counter must say what they do.
//
// L5 (pause guard threshold), L6 (declared default), L8 (shared retention runtime config) are
// exercised directly. L7 is a comment and L9 lives inside a directory walk that needs a real
// home, so those two are asserted as source shape and labelled as such.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = rel => readFileSync(join(root, rel), 'utf8');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

const { programPauseIssue, PROGRAM_PAUSE_DENY_MS } = await import('../../lib/shells/program-pause-guard.js');
const { longSleepDenial } = await import('../../lib/shells/job-wait-guidance.js');
const { DEFAULT_BASH_TIMEOUT_MS } = await import('../../lib/shells/constants.js');
const { mountSpillRetention } = await import('../../lib/shells/spill-retention-runtime.js');

console.log('L5 the two guards agree on the boundary');
{
    check('the threshold is five seconds', PROGRAM_PAUSE_DENY_MS === 5000);
    check('a program waiting exactly 5 s is denied', programPauseIssue('setTimeout(() => {}, 5000);') !== undefined);
    check('a program waiting 4999 ms still runs', programPauseIssue('setTimeout(() => {}, 4999);') === undefined);
    check('a command sleeping exactly 5 s is denied', longSleepDenial('sleep 5') !== null);
    check('a command sleeping four seconds runs', longSleepDenial('sleep 4') === null);
    const pause = programPauseIssue('setTimeout(() => {}, 6000);');
    check('the denial text states the length that was refused', typeof pause?.what === 'string' && pause.what.includes('6000'));
}

console.log('L6 the declared default matches the runtime one');
{
    const declared = /export declare const DEFAULT_BASH_TIMEOUT_MS = (\d+);/.exec(read('lib/shells/constants.d.ts'))?.[1];
    check('constants.d.ts declares the value constants.js exports', Number(declared) === DEFAULT_BASH_TIMEOUT_MS);
    check('the runtime default is 30 s', DEFAULT_BASH_TIMEOUT_MS === 30000);
}

console.log('L8 one runtime, and the rows that lose the argument are told');
{
    const config = (retentionDays, sweepEnabled = true) => ({ sweepEnabled, retentionDays });
    const calls = [];
    const report = message => calls.push(message);
    const first = mountSpillRetention(config(7), { report });
    const second = mountSpillRetention(config(30), { report });
    const third = mountSpillRetention(config(30), { report });
    check('a different retention config is reported once, not per row', calls.length === 1 && calls[0].includes('7') && calls[0].includes('30'));
    check('the report names both configs', /already running with/.test(calls[0] ?? ''));
    first();
    second();
    check('the runtime stays up while a row still holds it', calls.length === 1);
    third();
    const after = [];
    const fourth = mountSpillRetention(config(3), { report: message => after.push(message) });
    check('after the last holder leaves, a new config becomes the effective one', after.length === 0);
    fourth();
    const off = mountSpillRetention(config(7, false), { report: message => calls.push(message) });
    check('a row with sweeping off mounts nothing and reports nothing', calls.length === 1);
    off();
}

console.log('source shape');
{
    const hostTool = read('lib/shells/host-tool.js');
    check('L7 the 30 s default is named as a deliberate deviation', /Deliberate deviation from the host contract/.test(hostTool) && /120 s/.test(hostTool));

    const reclaim = read('lib/cli/cache-reclaim.js');
    check('L9 the batch sweeps are memoized once per command', /\(pendingSweep \?\?= sweepPendingScratch/.test(reclaim) && /\(siblingSweep \?\?= reclaimNiubashSiblings/.test(reclaim));
    check('L9 each sweep is called from exactly one place', (reclaim.match(/sweepPendingScratch\(/g) ?? []).length === 1 && (reclaim.match(/reclaimNiubashSiblings\(/g) ?? []).length === 1);
    check('L9 a rename is not counted as deleted bytes', !/item\.action === 'reused'[\s\S]{0,20}deletedBytes/.test(reclaim) && /if \(item\.action === 'deleted'\)\s*\n\s*result\.deletedBytes \+= item\.bytes;/.test(reclaim));
    check('L9 the dead local inside() helper is gone', !/^function inside\(/mu.test(reclaim));
    check('L9 the quarantine detail is not written and deleted again', !/reclaimed all but the newest quarantines';\s*\n\s*delete item\.detail;/.test(reclaim));
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
