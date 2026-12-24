// A pending record used to be droppable only when its root was *gone*. Three shapes escaped that:
// a cleanup that removed the data but left the directory, a record whose root was never a
// `dsh-ops-results-<digest>` directory at all (an older build registered the sandbox's granted
// --temp directory), and a ledger that refuses the delete. `pending` could only grow and no command
// could clear it. These tests pin the shapes apart, prove the pass settles the two that owe nothing,
// prove it never touches a foreign directory, prove a refused delete is not counted as settled, and
// prove forget-legacy drops the record without deleting a single file.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { forgetLegacyCleanupRoots, pendingRecordState, runResultCacheGc } from '../../lib/kernel/result-cache-gc.js';
import { completeCleanupRoot, listPendingCleanup, markCleanupRootLive, registerCleanupRoot, setCleanupRegistryDir } from '../../lib/kernel/result-cleanup-registry.js';
import { commandResultCache } from '../../lib/cli/result-cache.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => {
    if (condition) { passed += 1; console.log('ok   ' + name); }
    else { failures.push(name); console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail)); }
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-pending-'));
const cacheDir = path.join(dir, 'cache');
const registryDir = path.join(dir, 'registry');
fs.mkdirSync(cacheDir);
fs.mkdirSync(registryDir);
setCleanupRegistryDir(registryDir);
const budget = { sweepEnabled: true, maxAgeMs: 0, maxRoots: 0, maxTotalBytes: 0 };
// Production keeps these roots inside the configured cache directory; a root built beside it is
// settled by the ledger loop but invisible to the sweep walk.
const cacheRoot = (hex) => path.join(cacheDir, 'dsh-ops-results-' + hex.repeat(64));
const record = (root, now) => registerCleanupRoot(root, { sessionHeading: 'a'.repeat(64), workspaceRoot: dir }, now ?? Date.now());
/** The ledger file that carries one root; the name is a sha256 the module does not export. */
const recordFileFor = (target) => {
    for (const name of fs.readdirSync(registryDir)) {
        if (!name.endsWith('.json'))
            continue;
        try {
            if (JSON.parse(fs.readFileSync(path.join(registryDir, name), 'utf8')).root === target)
                return path.join(registryDir, name);
        }
        catch { /* a foreign entry is not ours */ }
    }
    return undefined;
};
/** Replace a record file with a directory, so no delete of that path can succeed. */
const blockRecordFile = (target) => {
    const file = recordFileFor(target);
    fs.rmSync(file);
    fs.mkdirSync(file);
    fs.writeFileSync(path.join(file, 'holder'), '');
    return file;
};

const emptyRoot = cacheRoot('a');
const goneRoot = cacheRoot('b');
const dataRoot = cacheRoot('c');
const liveRoot = cacheRoot('d');
const foreignRoot = path.join(dir, 'dsh-GaL02X');
for (const root of [emptyRoot, dataRoot, liveRoot, foreignRoot]) fs.mkdirSync(root);
// A real root holds one session shard with a snapshot inside it: anything else at the root is
// `unknown-entry` to the walk, which would make the data count untestable.
const dataShard = path.join(dataRoot, 's-' + 'b'.repeat(64));
fs.mkdirSync(dataShard);
fs.writeFileSync(path.join(dataShard, '0123abcd-0000-4000-8000-000000000000.json'), '{}');
fs.writeFileSync(path.join(foreignRoot, 'all.out'), 'spill');
const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
for (const root of [emptyRoot, goneRoot, dataRoot, liveRoot]) record(root);
record(foreignRoot, twoDaysAgo);
record(cacheRoot('f'));
const blockedFile = blockRecordFile(cacheRoot('f'));
record(cacheRoot('e'));
const stuckFile = blockRecordFile(cacheRoot('e'));
markCleanupRootLive(liveRoot);

ok('an empty cache root owes nothing', pendingRecordState({ root: emptyRoot }) === 'empty');
ok('a missing cache root owes nothing', pendingRecordState({ root: goneRoot }) === 'gone');
ok('a cache root that still holds a file owes cleanup', pendingRecordState({ root: dataRoot }) === 'owe');
ok('a root this process is using is never settled', pendingRecordState({ root: liveRoot }) === 'live');
ok('a granted temp directory is foreign, not a cache root', pendingRecordState({ root: foreignRoot }) === 'foreign');
ok('a path that is not a directory is left alone', pendingRecordState({ root: path.join(dir, 'absent-file') }) === 'gone'
    && (fs.writeFileSync(path.join(dir, 'a-file'), ''), pendingRecordState({ root: path.join(dir, 'a-file') }) === 'unreadable'));
// The two blocked entries are directories, so the reader skips them; they are still on disk.
ok('the ledger starts with five readable records', listPendingCleanup().length === 5, String(listPendingCleanup().length));
ok('a refused delete reports false and keeps the entry on disk',
    completeCleanupRoot(cacheRoot('e')) === false && fs.existsSync(stuckFile));
fs.rmSync(stuckFile, { recursive: true, force: true });

const report = runResultCacheGc({ dir: cacheDir, budget, apply: false });
// The sweep and the settle loop are two different code paths: a record whose root sits outside
// `cacheDir` is still settled by the ledger loop while the walk sees nothing, so the state counts
// would silently stay zero. These three assertions pin the walk, not just the ledger.
ok('the sweep walks the roots the ledger names', report.scanned === 3, String(report.scanned));
ok('it classifies what it saw',
    report.states.empty === 1 && report.states.data === 1 && report.states.live === 1, JSON.stringify(report.states));
ok('a data-bearing root is counted with its bytes',
    report.roots === 2 && report.totalBytes >= 2, JSON.stringify({ roots: report.roots, bytes: report.totalBytes }));
ok('the pass settles the empty and the missing record', report.settled === 2, JSON.stringify({ settled: report.settled, failed: report.failed }));
// A record whose file cannot even be read is invisible to the pass (the reader skips it), so the
// count below is the readable set only. The "refused delete is not settled" contract is pinned on
// completeCleanupRoot itself, above.
ok('only the two readable settled records are counted', report.settled === 2, String(report.settled));
ok('it reports the foreign record separately', report.legacy === 1, JSON.stringify({ legacy: report.legacy }));
ok('it reports what is left', report.pending === 3, String(report.pending));
ok('the empty directory is gone too', !fs.existsSync(emptyRoot));
// This pass runs with apply:false, so it never sweeps: the empty-root report below is pinned
// separately, on a pass that does. An assertion here would be true whatever the sweep does.
ok('the settled records really left the ledger',
    !listPendingCleanup().some((entry) => entry.root === emptyRoot || entry.root === goneRoot));
ok('the data-bearing root and its record stay',
    fs.existsSync(dataRoot) && listPendingCleanup().some((entry) => entry.root === dataRoot));
ok('the live root keeps its record', listPendingCleanup().some((entry) => entry.root === liveRoot));
ok('the foreign directory keeps every file and its record',
    fs.existsSync(path.join(foreignRoot, 'all.out')) && listPendingCleanup().some((entry) => entry.root === foreignRoot));
ok('the blocked record is still where it was', fs.existsSync(blockedFile));
fs.rmSync(blockedFile, { recursive: true, force: true });

const second = runResultCacheGc({ dir: cacheDir, budget, apply: false });
ok('a second pass settles nothing more',
    second.settled === 0 && second.pending === 3 && second.legacy === 1,
    JSON.stringify({ settled: second.settled, pending: second.pending, legacy: second.legacy }));

const youngForeign = path.join(dir, 'dsh-YOUNG1');
fs.mkdirSync(youngForeign);
fs.writeFileSync(path.join(youngForeign, 'spill.out'), 'x');
record(youngForeign);
const refused = commandResultCache('forget-legacy', {});
ok('forget-legacy refuses without --yes', refused === 2 && listPendingCleanup().length === 4, String(refused));
const dropped = forgetLegacyCleanupRoots();
ok('the aged foreign record is forgotten, the young one and both cache roots are kept',
    dropped.forgotten === 1 && dropped.kept === 3 && dropped.inspected === 4, JSON.stringify(dropped));
ok('the foreign directory keeps every file after the record is gone',
    !listPendingCleanup().some((entry) => entry.root === foreignRoot) && fs.existsSync(path.join(foreignRoot, 'all.out')));
const again = forgetLegacyCleanupRoots({ olderThanMs: 0 });
ok('the age floor is what protects a running session, not the state alone',
    again.forgotten === 1 && !listPendingCleanup().some((entry) => entry.root === youngForeign), JSON.stringify(again));
ok('both cache-root records are still there',
    listPendingCleanup().length === 2 && listPendingCleanup().every((entry) => entry.root === dataRoot || entry.root === liveRoot));

const remaining = listPendingCleanup();
ok('completeCleanupRoot reports whether the record is really gone',
    completeCleanupRoot(dataRoot) === true && listPendingCleanup().length === remaining.length - 1,
    JSON.stringify({ before: remaining.length, after: listPendingCleanup().length }));
for (const entry of listPendingCleanup()) completeCleanupRoot(entry.root);
setCleanupRegistryDir(undefined);
fs.rmSync(dir, { recursive: true, force: true });

// The settle loop and the sweep both see an empty root: the loop removes it and drops the record,
// and the inspection taken before it still says `empty`, which is reclaimable. Only apply:true
// sweeps, so only this mode can show the ENOENT that used to be reported as a failure on the
// very pass that had just succeeded.
{
    const fresh = path.join(cacheDir, 'dsh-ops-results-' + 'b'.repeat(64));
    fs.mkdirSync(fresh, { recursive: true });
    const { registerCleanupRoot } = await import('../../lib/kernel/result-cleanup-registry.js');
    registerCleanupRoot(fresh, { sessionHeading: 's-fresh', workspaceRoot: cacheDir });
    const applied = runResultCacheGc({ dir: cacheDir, budget, apply: true, writersStopped: true, now: () => Date.now() });
    ok('an applied pass that settles an empty root reports no failed reclaim',
        applied.failed === 0 && applied.errors.length === 0,
        JSON.stringify({ failed: applied.failed, errors: applied.errors, settled: applied.settled }));
}

console.log(`\n${failures.length === 0 ? 'PASS' : 'FAIL ' + failures.length}`);
process.exit(failures.length === 0 ? 0 : 1);
