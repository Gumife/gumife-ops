/**
 * A Niubash sibling removal that failed is a failed reclaim, not a quiet "kept".
 *
 * `moveAsideAndRemove` used to report the aside name after a failed removal, so the caller's
 * lookup by the sibling's own path found nothing and the row fell back to `kept` with no detail
 * and no error: the bytes stayed on disk and the command exited 0. These checks pin the verdict
 * that reaches the report.
 */
import fs from 'node:fs';
import path from 'node:path';
import { reclaimNiubashSiblings } from '../../lib/cli/niubash-payload.js';
import { siblingOutcome } from '../../lib/cli/cache-reclaim.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const work = path.join(ROOT, '.scratch');
fs.mkdirSync(work, { recursive: true });
const keep = fs.mkdtempSync(path.join(work, 'sibling-failure-'));
const source = fs.readFileSync(path.join(ROOT, 'lib', 'cli', 'niubash-payload.js'), 'utf8');
const reclaim = fs.readFileSync(path.join(ROOT, 'lib', 'cli', 'cache-reclaim.js'), 'utf8');

// The verdict the report reads.
const absent = siblingOutcome({ path: 's', kind: 'niubash-sibling' }, undefined);
ok('1 no decision means kept', absent.action === 'kept' && absent.failed === undefined && absent.detail === undefined);
ok('2 a removal is reported as deleted', siblingOutcome({}, { action: 'removed', path: 's', bytes: 1 }).action === 'deleted');
ok('3 a reuse keeps its own name', siblingOutcome({}, { action: 'reused', path: 's', bytes: 1 }).action === 'reused');
ok('4 a restore keeps its own name', siblingOutcome({}, { action: 'restored', path: 's', bytes: 1 }).action === 'restored');
const failed = siblingOutcome({}, { action: 'kept', path: 's', bytes: 1, detail: 'could not remove it: EBUSY', failed: true, aside: 's.reclaim-1' });
ok('5 a failed removal stays kept but says so', failed.action === 'kept' && failed.failed === true && failed.detail === 'could not remove it: EBUSY');
ok('6 the aside location is carried through', failed.aside === 's.reclaim-1');
ok('7 a clean verdict carries no failure flag', siblingOutcome({}, { action: 'removed', path: 's', bytes: 1 }).failed === undefined);

// Real siblings, injected verification and filesystem so each failure is reachable.
const parent = path.join(keep, 'dsh-ops');
const target = path.join(parent, 'niubash');
const makeSibling = (name) => {
    const directory = path.join(parent, name);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'niu.exe'), 'x');
    return directory;
};
fs.mkdirSync(parent, { recursive: true });
fs.mkdirSync(target, { recursive: true });
const verify = () => 'ok';
const base = path.basename(target);

const stuck = makeSibling(base + '.stage-stuck');
const refused = reclaimNiubashSiblings(target, { verify, remove: () => { throw new Error('EBUSY'); } });
const stuckDecision = refused.find((entry) => entry.path === stuck);
ok('8 a refused removal is still keyed by the sibling path', stuckDecision !== undefined, JSON.stringify(refused.map((entry) => entry.path)));
ok('9 a refused removal reports the failure', stuckDecision?.failed === true && stuckDecision?.action === 'kept', JSON.stringify(stuckDecision));
ok('10 it says where the bytes went', stuckDecision?.aside === stuck + '.reclaim-' + (stuckDecision?.aside ?? '').split('.reclaim-')[1], String(stuckDecision?.aside));
ok('11 and why they stayed', typeof stuckDecision?.detail === 'string' && stuckDecision.detail.includes('could not remove it'), String(stuckDecision?.detail));
fs.rmSync(stuck, { recursive: true, force: true });

const unrenamable = makeSibling(base + '.stage-norename');
const refusedRename = reclaimNiubashSiblings(target, { verify, rename: () => { throw new Error('EACCES'); } });
const renameDecision = refusedRename.find((entry) => entry.path === unrenamable);
ok('12 a refused rename is a failure too', renameDecision?.failed === true && renameDecision?.aside === undefined, JSON.stringify(renameDecision));
ok('13 a refused rename says why', (renameDecision?.detail ?? '').includes('could not move it aside'), String(renameDecision?.detail));
fs.rmSync(unrenamable, { recursive: true, force: true });

// The target is missing: the same siblings are reuse and restore candidates.
fs.rmSync(target, { recursive: true, force: true });
const restorable = makeSibling(base + '.previous-old');
const reuseBlocked = reclaimNiubashSiblings(target, { verify, rename: () => { throw new Error('EACCES'); } });
const restoreDecision = reuseBlocked.find((entry) => entry.path === restorable);
ok('14 a refused restore is a failure', restoreDecision?.failed === true && (restoreDecision?.detail ?? '').includes('could not restore it'), JSON.stringify(restoreDecision));
fs.rmSync(restorable, { recursive: true, force: true });
const reusable = makeSibling(base + '.stage-fresh');
const reuseBlocked2 = reclaimNiubashSiblings(target, { verify, rename: () => { throw new Error('EACCES'); } });
const reuseDecision = reuseBlocked2.find((entry) => entry.path === reusable);
ok('15 a refused reuse is a failure', reuseDecision?.failed === true && (reuseDecision?.detail ?? '').includes('could not reuse it'), JSON.stringify(reuseDecision));

// A healthy removal still works and reports no failure.
const removable = makeSibling(base + '.stage-clean');
fs.mkdirSync(target, { recursive: true });
const cleaned = reclaimNiubashSiblings(target, { verify });
const cleanDecision = cleaned.find((entry) => entry.path === removable);
ok('16 a healthy removal says removed', cleanDecision?.action === 'removed' && cleanDecision?.failed === undefined, JSON.stringify(cleanDecision));
ok('17 the bytes are actually gone', !fs.existsSync(removable));

fs.rmSync(keep, { recursive: true, force: true });

// Static gates: the verdict has to reach the report, and the aside must not replace the key.
ok('18 the failure path keeps the sibling as the key', /return \{ action: 'kept', path: full, aside, bytes,/u.test(source));
ok('19 every failing path is marked', (source.match(/failed: true/gu) ?? []).length === 4, String((source.match(/failed: true/gu) ?? []).length));
ok('20 the row reads the verdict through one helper', /const outcome = siblingOutcome\(item, decisions\.find/u.test(reclaim));
ok('21 a failed verdict counts as an error', /if \(outcome\.failed === true\)\n\s+result\.errors \+= 1;/u.test(reclaim));

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }