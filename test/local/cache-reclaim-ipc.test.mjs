/**
 * The Bash IPC families the cache command reports and reclaims.
 *
 * Older generations were removed by the apply run while the preview listed none of them, and the
 * preview decided quarantined copies by its own count of positions, so the two could disagree
 * about which copy survives. Both families now read one dry run of the sweep that removes them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_KINDS, IPC_TOGETHER, cacheInventory, cacheReclaim, commandCache, ipcPlan, ipcRows, sumTotals } from '../../lib/cli/cache-reclaim.js';
import { bashIpcInventory } from '../../lib/bash-ipc.js';
import { recordPendingScratch } from '../../lib/cli/pending-scratch.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const work = path.join(ROOT, '.scratch');
fs.mkdirSync(work, { recursive: true });
const created = [];
const tempNow = Date.now();
const makeHome = () => {
    const home = fs.mkdtempSync(path.join(work, 'ipc-rows-'));
    created.push(home);
    fs.mkdirSync(path.join(home, 'dsh-ops', 'bash-ipc'), { recursive: true });
    fs.mkdirSync(path.join(home, 'tmp'), { recursive: true });
    return home;
};
const NAME = (digit) => String(digit).repeat(24);
const generation = (home, name, bytes, ageMs) => {
    const directory = path.join(home, 'dsh-ops', 'bash-ipc', name);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, '.ops-lifecycle.json'), JSON.stringify({ version: 1 }));
    fs.writeFileSync(path.join(directory, 'payload.bin'), 'x'.repeat(bytes));
    const stamp = (tempNow - ageMs) / 1000;
    fs.utimesSync(directory, stamp, stamp);
    return directory;
};
const quarantine = (home, name, bytes, ageMs) => generation(home, name, bytes, ageMs);

// The rows themselves, decided by a plan rather than by counting positions.
const syntheticRoot = path.join(work, 'synthetic-ipc');
for (const name of ['a', 'b', 'c', 'd', 'e', 'f'])
    fs.mkdirSync(path.join(syntheticRoot, name), { recursive: true });
const synthetic = { root: syntheticRoot, entries: [
    { name: 'a', kind: 'generation', bytes: 10, files: 1, current: false },
    { name: 'b', kind: 'generation', bytes: 20, files: 1, current: true },
    { name: 'c', kind: 'quarantine', bytes: 30, files: 1, current: false },
    { name: 'd', kind: 'retired', bytes: 40, files: 1, current: false },
    { name: 'e', kind: 'staging', bytes: 50, files: 1, current: false },
    { name: 'f', kind: 'other', bytes: 60, files: 1, current: false },
] };
const rows = ipcRows(synthetic, { removed: ['a', 'c', 'd'] });
ok('1 every planned name becomes reclaimable', rows.filter((row) => row.decision === 'reclaimable').map((row) => path.basename(row.path)).join(',') === 'a,c,d');
ok('2 an unplanned generation is kept with a reason', rows.find((row) => row.path.endsWith('b'))?.decision === 'kept' && /retained/.test(rows.find((row) => row.path.endsWith('b'))?.detail ?? ''));
ok('3 the current generation is kept even when the plan names it', ipcRows(synthetic, { removed: ['b'] }).find((row) => row.path.endsWith('b'))?.decision !== 'reclaimable');
ok('4 unknown directory kinds produce no row', rows.length === 5, String(rows.length));
ok('5 every row carries the kind it is reported under', rows.every((row) => row.kind === row.evidence));
ok('6 quarantine and generation are separate kinds', rows.find((row) => row.path.endsWith('c'))?.kind === 'ipc-quarantine' && rows.find((row) => row.path.endsWith('a'))?.kind === 'ipc-generation');
ok('7 a path that is not a plain directory is unverified', ipcRows({ ...synthetic, root: path.join(work, 'missing-root') }, { removed: ['a'] })[0].decision === 'unverified');
ok('8 a reclaimable row carries no stale detail', rows.find((row) => row.path.endsWith('a'))?.detail === undefined);
const totalsCheck = sumTotals([{ decision: 'reclaimable', bytes: 3, files: 1 }, { decision: 'kept', bytes: 5, files: 2 }, { decision: 'unverified', bytes: 7, files: 3 }]);
ok('9 totals add up per verdict', totalsCheck.reclaimableBytes === 3 && totalsCheck.keptBytes === 5 && totalsCheck.unverifiedBytes === 7 && totalsCheck.files === 6, JSON.stringify(totalsCheck));

// A real IPC root: the newest generation and the two newest quarantined copies survive.
const home = makeHome();
generation(home, NAME(1), 4000, 1000);
generation(home, NAME(2), 6000, 60_000);
quarantine(home, NAME(3) + '.bad-a1', 2000, 10_000);
quarantine(home, NAME(4) + '.bad-b2', 3000, 30_000);
quarantine(home, NAME(5) + '.bad-c3', 5000, 50_000);
const inventory = cacheInventory({ home, tmpRoot: path.join(home, 'tmp'), now: tempNow });
const ipcItems = inventory.items.filter((item) => item.kind === 'ipc-generation' || item.kind === 'ipc-quarantine');
ok('10 generations are listed at all', ipcItems.filter((item) => item.kind === 'ipc-generation').length === 2, JSON.stringify(ipcItems.map((item) => item.kind)));
ok('11 the older generation is reclaimable', ipcItems.find((item) => item.path.endsWith(NAME(2)))?.decision === 'reclaimable');
ok('12 the newest generation is kept', ipcItems.find((item) => item.path.endsWith(NAME(1)))?.decision === 'kept');
ok('13 only the third-newest quarantined copy is reclaimable', ipcItems.filter((item) => item.kind === 'ipc-quarantine' && item.decision === 'reclaimable').map((item) => path.basename(item.path)).join(',') === NAME(5) + '.bad-c3');
ok('14 the listed bytes are the directories', ipcItems.filter((item) => item.kind === 'ipc-generation').reduce((sum, item) => sum + item.bytes, 0) >= 10_000);

// Apply: both families are removed together, and every removed byte is reported once.
const applied = cacheReclaim({ apply: true, allHostsStopped: true, kinds: ['ipc-generation', 'ipc-quarantine'], home, tmpRoot: path.join(home, 'tmp'), now: tempNow, log: () => { } });
const removedGeneration = applied.items.find((item) => item.path.endsWith(NAME(2)));
ok('15 the older generation is deleted', removedGeneration?.action === 'deleted', JSON.stringify(removedGeneration));
ok('16 it is gone from disk', !fs.existsSync(path.join(home, 'dsh-ops', 'bash-ipc', NAME(2))));
ok('17 the newest generation survives', fs.existsSync(path.join(home, 'dsh-ops', 'bash-ipc', NAME(1))));
ok('18 the third-newest quarantine is deleted', !fs.existsSync(path.join(home, 'dsh-ops', 'bash-ipc', NAME(5) + '.bad-c3')));
ok('19 the retained quarantines stay', fs.existsSync(path.join(home, 'dsh-ops', 'bash-ipc', NAME(3) + '.bad-a1')) && fs.existsSync(path.join(home, 'dsh-ops', 'bash-ipc', NAME(4) + '.bad-b2')));
ok('20 the freed bytes are counted', applied.deletedBytes >= 9000, String(applied.deletedBytes));
ok('21 nothing failed', applied.errors === 0, String(applied.errors));

// Asking for one family changes neither: the sweep retains them by one rule.
const partialHome = makeHome();
generation(partialHome, NAME(6), 4000, 1000);
generation(partialHome, NAME(7), 6000, 60_000);
quarantine(partialHome, NAME(8) + '.bad-d4', 2000, 1000);
quarantine(partialHome, NAME(9) + '.bad-e5', 3000, 20_000);
quarantine(partialHome, NAME(0) + '.bad-f6', 5000, 40_000);
const oneFamily = cacheReclaim({ apply: true, allHostsStopped: true, kinds: ['ipc-quarantine'], home: partialHome, tmpRoot: path.join(partialHome, 'tmp'), now: tempNow, log: () => { } });
ok('22 asking for one family removes nothing', fs.existsSync(path.join(partialHome, 'dsh-ops', 'bash-ipc', NAME(7))) && fs.existsSync(path.join(partialHome, 'dsh-ops', 'bash-ipc', NAME(0) + '.bad-f6')));
const blocked = oneFamily.items.filter((item) => item.kind === 'ipc-generation' || item.kind === 'ipc-quarantine');
const blockedRows = blocked.filter((item) => item.decision === 'reclaimable');
ok('23 the report says why', blockedRows.length === 2 && blockedRows.every((item) => item.detail === IPC_TOGETHER) && blockedRows.filter((item) => item.kind === 'ipc-quarantine').every((item) => item.action === 'kept'), JSON.stringify(blockedRows.map((item) => item.detail)));
ok('24 nothing is claimed as deleted', blocked.every((item) => item.action !== 'deleted'));

// A pending record whose directory is gone is dropped by a run that asked for it, even with no row.
const pendingHome = makeHome();
const scratch = path.join(pendingHome, 'tmp', 'dsh-ops-bash-gone01');
fs.mkdirSync(scratch, { recursive: true });
recordPendingScratch({ root: path.join(pendingHome, 'dsh-ops', 'pending'), kind: 'bash', pinSha256: 'a'.repeat(64), scratch, reason: 'test', now: () => tempNow });
fs.rmSync(scratch, { recursive: true, force: true });
cacheReclaim({ apply: true, allHostsStopped: true, kinds: ['pending-scratch'], home: pendingHome, tmpRoot: path.join(pendingHome, 'tmp'), now: tempNow, log: () => { } });
const pendingLeft = fs.readdirSync(path.join(pendingHome, 'dsh-ops', 'pending')).filter((name) => name.endsWith('.json'));
ok('25 a record for a gone directory is discarded', pendingLeft.length === 0, JSON.stringify(pendingLeft));

// The summary lines describe the rows above them.
const printed = [];
const log = console.log;
console.log = (line) => { printed.push(String(line)); };
try { commandCache('status', { kinds: ['ipc-generation'], home, now: tempNow, json: true }); } finally { console.log = log; }
const parsed = JSON.parse(printed.join('\n'));
const expectedTotals = sumTotals(parsed.items);
ok('26 a filtered report totals only its own rows', JSON.stringify(parsed.totals) === JSON.stringify(expectedTotals), JSON.stringify(parsed.totals));
ok('27 and lists only that kind', parsed.items.every((item) => item.kind === 'ipc-generation'));

for (const directory of created)
    fs.rmSync(directory, { recursive: true, force: true });

// Static gates: one plan drives both the preview and the run.
const source = fs.readFileSync(path.join(ROOT, 'lib', 'cli', 'cache-reclaim.js'), 'utf8');
ok('28 the new kind is a reportable kind', CACHE_KINDS.includes('ipc-generation'));
ok('29 the inventory reads its IPC plan once', source.includes("items.push(...ipcRows(ipc, ipcPlan(ipc)));"));
ok('30 the per-item loop never deletes an IPC family', /if \(item\.kind === 'ipc-quarantine' \|\| item\.kind === 'ipc-generation'\)\n\s+continue;/u.test(source));
ok('31 the two families are swept together or not at all', /const requested = \['ipc-quarantine', 'ipc-generation'\]\.filter/u.test(source) && source.includes('requested.length === 1'));
ok('32 the preview totals come from the printed rows', source.includes('const totals = sumTotals(items);') && source.includes('items, totals,') && !source.includes('report.totals'));
ok('33 a pending run sweeps before deciding rows', /if \(apply && wanted\.has\('pending-scratch'\)\)\n\s+sweepOnce\(\);/u.test(source));

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }