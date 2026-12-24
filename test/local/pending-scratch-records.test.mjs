/**
 * Two failed downloads of the same pin keep two directories, and each keeps its own record.
 *
 * The record file used to be named after the kind and the pin alone, so the second failure
 * overwrote the first record and the first directory became invisible: no inventory row, no sweep,
 * no way to reclaim it. These checks pin one record per kept directory, and make sure dropping one
 * record does not strand the directory another one names.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
    discardPendingRecord, pendingRoot, planPendingSweep, readPendingRecords,
    recordPendingScratch, sweepPendingScratch,
} from '../../lib/cli/pending-scratch.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const work = path.join(ROOT, '.scratch');
fs.mkdirSync(work, { recursive: true });
const keep = fs.mkdtempSync(path.join(work, 'pending-records-'));
const home = path.join(keep, 'home');
const tmpRoot = path.join(keep, 'tmp');
fs.mkdirSync(tmpRoot, { recursive: true });
const SHA = 'a'.repeat(64);
const makeScratch = (name, bytes) => {
    const directory = path.join(tmpRoot, name);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'payload.bin'), Buffer.alloc(bytes, 7));
    return fs.realpathSync.native(directory);
};
const record = (scratch, reason = 'the download did not complete') => recordPendingScratch({
    root: pendingRoot(home), kind: 'bash', pinSha256: SHA, scratch, reason,
});
const files = () => fs.readdirSync(pendingRoot(home)).filter((name) => name.endsWith('.json')).sort();

try {
    // Two failures, same pin, two directories.
    const first = makeScratch('dsh-ops-bash-first1', 400);
    const second = makeScratch('dsh-ops-bash-second2', 700);
    const firstRecord = record(first);
    const secondRecord = record(second);

    ok('1 both failures left a record', files().length === 2, JSON.stringify(files()));
    ok('2 the two records are different files', files()[0] !== files()[1], JSON.stringify(files()));
    ok('3 each record names its own directory', firstRecord.scratch !== secondRecord.scratch, firstRecord.scratch);
    const read = readPendingRecords(pendingRoot(home));
    ok('4 both records read back valid', read.records.length === 2 && read.invalid.length === 0, JSON.stringify({ records: read.records.length, invalid: read.invalid.length }));
    const named = new Set(read.records.map((entry) => entry.scratch));
    ok('5 both kept directories are reachable through the ledger', named.has(first) && named.has(second), JSON.stringify([...named]));
    ok('6 the ledger measures each directory separately', read.records.find((entry) => entry.scratch === first)?.bytes === 400 && read.records.find((entry) => entry.scratch === second)?.bytes === 700, JSON.stringify(read.records.map((entry) => entry.bytes)));

    // Dropping one record must not strand the other directory.
    discardPendingRecord(pendingRoot(home), firstRecord);
    const afterDrop = readPendingRecords(pendingRoot(home)).records;
    ok('7 dropping one record leaves the other', afterDrop.length === 1 && afterDrop[0].scratch === second, JSON.stringify(afterDrop.map((entry) => entry.scratch)));
    ok('8 the directory it named is still on disk', fs.existsSync(first), first);
    const survivor = afterDrop[0];
    ok('9 the surviving record still names its own directory', survivor !== undefined && fs.existsSync(survivor.scratch) === true, survivor?.scratch ?? '(no record left)');

    // A record written by the older build (one file per pin) is still dropped by content.
    const legacyFile = path.join(pendingRoot(home), 'bash-' + SHA.slice(0, 12) + '.json');
    fs.writeFileSync(legacyFile, JSON.stringify({ ...firstRecord, scratch: first }, null, 2) + '\n');
    ok('10 the legacy name is recognised as a record', readPendingRecords(pendingRoot(home)).records.length === 2);
    discardPendingRecord(pendingRoot(home), firstRecord);
    ok('11 a legacy-named record is dropped by its contents', !fs.existsSync(legacyFile));

    // The plan lists both, and a tighter budget reclaims both.
    record(first);
    const plan = planPendingSweep({ home, tmpRoot, keepCount: 1, keepBytes: 1 << 30, keepAgeMs: 7 * 24 * 3600 * 1000 });
    ok('12 the plan sees both kept directories', plan.items.length === 2, JSON.stringify(plan.items.map((item) => item.decision)));
    ok('13 a tighter count budget marks one reclaimable', plan.items.filter((item) => item.decision === 'reclaimable').length === 1, JSON.stringify(plan.items.map((item) => item.decision)));
    const swept = sweepPendingScratch({ home, tmpRoot, keepCount: 0, keepBytes: 1 << 30 });
    ok('14 a zero budget reclaims both', swept.removed.length === 2, JSON.stringify(swept.removed));
    ok('15 both records are gone after reclaiming', readPendingRecords(pendingRoot(home)).records.length === 0);
    ok('16 both directories are gone', !fs.existsSync(first) && !fs.existsSync(second));

    // A remove that fails keeps the bytes and rewrites that record to name the aside copy.
    const held = makeScratch('dsh-ops-bash-held3', 120);
    const spare = makeScratch('dsh-ops-bash-spare4', 50);
    record(held);
    const spareRecord = record(spare);
    const stuck = sweepPendingScratch({ home, tmpRoot, keepCount: 0, keepBytes: 1 << 30, remove: () => { throw new Error('still held'); } });
    ok('17 a failed removal keeps the directory', stuck.removed.length === 0 && stuck.kept.length === 2, JSON.stringify({ removed: stuck.removed, kept: stuck.kept }));
    const asideRecords = readPendingRecords(pendingRoot(home)).records.filter((entry) => entry.scratch.includes('.reclaim-'));
    ok('18 the kept copy is re-recorded under its aside name', asideRecords.length === 2, JSON.stringify(asideRecords.map((entry) => path.basename(entry.scratch))));
    ok('19 its old name is no longer registered', !readPendingRecords(pendingRoot(home)).records.some((entry) => entry.scratch === held));
    discardPendingRecord(pendingRoot(home), spareRecord);
    const left = readPendingRecords(pendingRoot(home)).records;
    ok('20 dropping the other record does not touch the aside record', left.length === 2 && left.every((entry) => entry.scratch.includes('.reclaim-')), JSON.stringify(left.map((entry) => path.basename(entry.scratch))));
    // Ownership is decided before the tree is measured. A record naming a directory outside the
    // temporary root is refused on the cheap checks alone, so a well-formed record pointing at a
    // large tree cannot make every sweep walk it.
    const outside = path.join(keep, 'outside-the-root');
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, 'bulk.bin'), Buffer.alloc(4096, 3));
    const outsideRecord = recordPendingScratch({ root: pendingRoot(home), kind: 'bash', pinSha256: 'b'.repeat(64), scratch: outside, reason: 'outside the temporary root' });
    const outsidePlan = planPendingSweep({ home, tmpRoot }).items.find((item) => item.scratch === outsideRecord.scratch);
    ok('26 a directory outside the temporary root stays unverified', outsidePlan?.decision === 'unverified', JSON.stringify(outsidePlan?.decision));
    ok('27 an unverified directory is not measured', outsidePlan?.measuredBytes === 0 && outsidePlan?.files === 0, JSON.stringify({ bytes: outsidePlan?.measuredBytes, files: outsidePlan?.files }));
}
finally {
    fs.rmSync(keep, { recursive: true, force: true });
}

// Static gates: the name has to include the directory, and the success path must not
// delete another attempt's record.
const source = fs.readFileSync(path.join(ROOT, 'lib', 'cli', 'pending-scratch.js'), 'utf8');
ok('21 the record name includes a digest of the directory', /function recordFile\(root, kind, pinSha256, scratch\)/u.test(source) && /createHash\('sha256'\)\.update\(scratch\)/u.test(source));
ok('22 writing a record names the directory it keeps', /recordFile\(root, record\.kind, record\.pinSha256, record\.scratch\)/u.test(source));
ok('23 dropping a record matches by contents, not by name', /value\?\.scratch !== scratch/u.test(source));
const provision = fs.readFileSync(path.join(ROOT, 'lib', 'cli', 'provision-shells.js'), 'utf8');
ok('24 a successful install no longer deletes the pin-wide record', !/discardPendingRecord\(pending, pin\.name, pin\.sha256\)/u.test(provision));
ok('25 the empty-download path drops the record it just wrote', /discardPendingRecord\(pending, record\)/u.test(provision));

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }