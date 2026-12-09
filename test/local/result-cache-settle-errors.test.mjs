// A pending record whose ledger entry refuses the delete is not settled, and the message saying so
// used to be unreachable in tests and then silently overwritten by the sweep's own error list. These
// checks pin the completion seam, the message, the merge, the count the sweep reports, and one real
// refusal on Windows (a read-only ledger entry).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { reclaimSelected, runResultCacheGc } from '../../lib/kernel/result-cache-gc.js';
import { completeCleanupRoot, listPendingCleanup, registerCleanupRoot, setCleanupRegistryDir } from '../../lib/kernel/result-cleanup-registry.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => {
    if (condition) { passed += 1; console.log('ok   ' + name); }
    else { failures.push(name); console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail)); }
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-settle-errors-'));
const cacheDir = path.join(dir, 'cache');
const registryDir = path.join(dir, 'registry');
fs.mkdirSync(cacheDir);
fs.mkdirSync(registryDir);
setCleanupRegistryDir(registryDir);
const budget = { sweepEnabled: true, maxAgeMs: 0, maxRoots: 0, maxTotalBytes: 0 };
const cacheRoot = (hex) => path.join(cacheDir, 'dsh-ops-results-' + hex.repeat(64));
const record = (root) => registerCleanupRoot(root, { sessionHeading: 'b'.repeat(64), workspaceRoot: dir }, Date.now());
const recordFileFor = (target) => {
    for (const name of fs.readdirSync(registryDir)) {
        if (!name.endsWith('.json'))
            continue;
        try {
            if (JSON.parse(fs.readFileSync(path.join(registryDir, name), 'utf8')).root === target)
                return path.join(registryDir, name);
        }
        catch { /* not ours */ }
    }
    return undefined;
};
const REFUSAL = 'the ledger record could not be removed';
const refusedComplete = () => false;

// 1. Both settlement branches ask the completer instead of the registry directly.
const gone = cacheRoot('1');
const empty = cacheRoot('2');
fs.mkdirSync(empty);
record(gone);
record(empty);
const before = listPendingCleanup().length;
const refused = runResultCacheGc({ dir: cacheDir, budget, apply: false, complete: refusedComplete });
ok('both settlement branches ask the injected completer',
    refused.settled === 0 && listPendingCleanup().length === before,
    JSON.stringify({ settled: refused.settled, records: listPendingCleanup().length }));
ok('a refused delete is reported once per record',
    refused.errors.filter((line) => line.includes(REFUSAL)).length === 2 && refused.pending === 2,
    JSON.stringify({ errors: refused.errors, pending: refused.pending }));
ok('the emptied directory is gone but its record stays, so the count is honest',
    !fs.existsSync(empty) && listPendingCleanup().some((entry) => entry.root === empty));
const settledPass = runResultCacheGc({ dir: cacheDir, budget, apply: false });
ok('the same records settle once the registry accepts the delete',
    settledPass.settled === 2 && settledPass.errors.length === 0 && settledPass.pending === 0,
    JSON.stringify({ settled: settledPass.settled, errors: settledPass.errors, pending: settledPass.pending }));

// 2. The sweep's completion seam reports the verdict too, instead of swallowing it.
const one = [{ name: 'dsh-ops-results-' + '3'.repeat(64), root: cacheRoot('3'), bytes: 10 }];
const sweepBounds = (over) => ({ remove: () => { }, complete: refusedComplete, maxRoots: 512, maxDurationMs: 2000, started: Date.now(), now: () => Date.now(), ...over });
const refusedSweep = reclaimSelected(one, sweepBounds({}));
ok('the sweep honours the completer verdict',
    refusedSweep.removed === 1 && refusedSweep.recordsDropped === 0 && refusedSweep.errors.some((line) => line.includes(REFUSAL)),
    JSON.stringify(refusedSweep));
const acceptedSweep = reclaimSelected(one, sweepBounds({ complete: () => true }));
ok('an accepted record drop is counted apart from the removal',
    acceptedSweep.removed === 1 && acceptedSweep.recordsDropped === 1 && acceptedSweep.errors.length === 0,
    JSON.stringify(acceptedSweep));

// 3. One pass that does both: a refused settlement and a refused removal, both in the report.
const orphanGone = cacheRoot('4');
record(orphanGone);
const spare = cacheRoot('5');
fs.mkdirSync(spare);
const mixed = runResultCacheGc({ dir: cacheDir, budget, apply: true, complete: refusedComplete, remove: () => { throw new Error('EBUSY: simulated'); } });
ok('a sweep error does not erase the settlement message',
    mixed.errors.some((line) => line.includes(REFUSAL)) && mixed.errors.some((line) => line.includes('EBUSY: simulated')) && mixed.failed === 1,
    JSON.stringify(mixed.errors));
ok('the refused settlement is still pending after a working sweep',
    mixed.settled === 0 && mixed.pending === 1,
    JSON.stringify({ settled: mixed.settled, pending: mixed.pending }));
completeCleanupRoot(orphanGone);
fs.rmdirSync(spare);

// 4. A record the sweep drops is counted as settled, not merely as a removal.
const lockOnly = cacheRoot('6');
const lockShard = path.join(lockOnly, 's-' + 'a'.repeat(64));
fs.mkdirSync(lockShard, { recursive: true });
fs.writeFileSync(path.join(lockShard, 'lock'), '');
record(lockOnly);
const swept = runResultCacheGc({ dir: cacheDir, budget, apply: true, writersStopped: true });
ok('a root the sweep removes also reports its record settled',
    swept.removed === 1 && swept.settled === 1 && swept.pending === 0 && !listPendingCleanup().some((entry) => entry.root === lockOnly),
    JSON.stringify({ removed: swept.removed, settled: swept.settled, pending: swept.pending }));

// 5. A real refusal: Windows refuses to unlink a read-only file, which is what a sandboxed or
//    handle-holding ledger looks like from here. Platforms that ignore the bit fall back to the seam.
const readOnly = cacheRoot('7');
record(readOnly);
const readOnlyFile = recordFileFor(readOnly);
let trapped = false;
try { fs.chmodSync(readOnlyFile, 0o444); trapped = true; }
catch { trapped = false; }
const realRefusal = runResultCacheGc({ dir: cacheDir, budget, apply: false });
if (trapped && fs.existsSync(readOnlyFile)) {
    ok('a read-only ledger entry is a real refusal, not a settled record',
        realRefusal.settled === 0 && realRefusal.errors.some((line) => line.includes(REFUSAL)) && listPendingCleanup().some((entry) => entry.root === readOnly),
        JSON.stringify({ settled: realRefusal.settled, errors: realRefusal.errors }));
    fs.chmodSync(readOnlyFile, 0o666);
    const recovered = runResultCacheGc({ dir: cacheDir, budget, apply: false });
    ok('the record settles on the pass after the lock is released',
        recovered.settled === 1 && recovered.errors.length === 0,
        JSON.stringify({ settled: recovered.settled, errors: recovered.errors }));
}
else {
    ok('this platform unlinks a read-only entry, so the plain pass settles it',
        !fs.existsSync(readOnlyFile) && !listPendingCleanup().some((entry) => entry.root === readOnly));
}

for (const entry of listPendingCleanup()) completeCleanupRoot(entry.root);
setCleanupRegistryDir(undefined);
fs.rmSync(dir, { recursive: true, force: true });

console.log('\n' + (failures.length === 0 ? 'PASS' : 'FAIL ' + failures.length));
process.exit(failures.length === 0 ? 0 : 1);
