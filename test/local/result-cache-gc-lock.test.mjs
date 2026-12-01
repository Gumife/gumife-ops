// H2: the collector used to unlink a lock before rmdir, which breaks the advisory exclusion the
// native cache relies on. The policy now lives in a pure function so it can be pinned on every
// platform, plus one real-filesystem pass where POSIX permission bits make it reachable.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { reclaimDecision, runResultCacheGc } from '../../lib/kernel/result-cache-gc.js';
import { commandResultCache } from '../../lib/cli/result-cache.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => {
    if (condition) { passed += 1; console.log('ok   ' + name); }
    else { failures.push(name); console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail)); }
};
const root = (state, ageMs = 60_000, reason) => ({ name: 'r', root: '/x', state, bytes: 0, files: 0, ageMs, mtimeMs: 0, shards: [], ...(reason === undefined ? {} : { reason }) });
const policy = (over = {}) => ({ grace: 1000, scopeOwned: false, writersStopped: false, overBudget: false, ...over });

ok('H2 a lock-only root is kept while a writer may still hold the lock',
    !reclaimDecision(root('lock-only'), policy()).reclaimable
    && reclaimDecision(root('lock-only'), policy()).reason === 'lock-holder-may-still-be-live',
    JSON.stringify(reclaimDecision(root('lock-only'), policy())));
ok('H2 the same root is reclaimed once the caller asserts every writer is stopped',
    reclaimDecision(root('lock-only'), policy({ writersStopped: true })).reclaimable);
ok('H2 an empty root needs no such assertion (it holds no lock)',
    reclaimDecision(root('empty'), policy()).reclaimable);
ok('H2 a data-bearing root is never a candidate, assertion or not',
    !reclaimDecision(root('data', 1e9), policy({ writersStopped: true })).reclaimable
    && reclaimDecision(root('data', 1e9), policy({ writersStopped: true })).reason === 'blocked-awaiting-authorized-purge');
ok('H2 the aggregate budget verdict outranks the data explanation',
    reclaimDecision(root('data', 1e9), policy({ overBudget: true })).reason === 'blocked-over-budget');
ok('H2 live and unknown roots are never candidates',
    !reclaimDecision(root('live', 1e9), policy({ writersStopped: true })).reclaimable
    && reclaimDecision(root('live'), policy()).reason === 'live-in-this-process'
    && !reclaimDecision(root('unknown', 1e9, 'foreign-owner'), policy({ writersStopped: true })).reclaimable);
ok('H2 a fresh root waits out the grace window unless this process owns it',
    reclaimDecision(root('empty', 0), policy()).reason === 'within-age-grace'
    && reclaimDecision(root('empty', 0), policy({ scopeOwned: true })).reclaimable
    && reclaimDecision(root('lock-only', 0), policy({ scopeOwned: true, writersStopped: true })).reclaimable);

// The pure policy is what fixes the defect; this pass proves the wiring, and it can only reach a
// lock-only root where POSIX mode bits are meaningful. Windows reports mode bits that always look
// group-writable, so every root there is classified 'unknown' and nothing is ever removed.
if (process.platform === 'win32') {
    console.log('skip the real-filesystem pass: Windows reports POSIX mode bits as 0o666/0o777, so no root is ever eligible here');
} else {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-lock-'));
    const hex = (c) => c.repeat(64);
    const emptyRoot = path.join(dir, 'dsh-ops-results-' + hex('a'));
    const lockRoot = path.join(dir, 'dsh-ops-results-' + hex('b'));
    const shard = path.join(lockRoot, 's-' + hex('c'));
    fs.mkdirSync(emptyRoot, { mode: 0o700 });
    fs.mkdirSync(shard, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(shard, 'lock'), '', { mode: 0o600 });
    const budget = { sweepEnabled: true, maxAgeMs: 0, maxRoots: 0, maxTotalBytes: 0 };
    const kept = runResultCacheGc({ dir, budget, apply: true });
    ok('H2 the sweep leaves the locked root and takes the empty one',
        kept.removed === 1 && fs.existsSync(lockRoot) && !fs.existsSync(emptyRoot),
        JSON.stringify({ removed: kept.removed, left: fs.readdirSync(dir) }));
    ok('H2 the report names why the locked root stayed',
        kept.details.some(entry => entry.state === 'lock-only' && entry.reason === 'lock-holder-may-still-be-live'),
        JSON.stringify(kept.details));
    const swept = runResultCacheGc({ dir, budget, apply: true, writersStopped: true });
    ok('H2 a stopped-writers pass reclaims it', swept.removed === 1 && !fs.existsSync(lockRoot), JSON.stringify(swept.details));
    fs.rmSync(dir, { recursive: true, force: true });
}

const refused = commandResultCache('reclaim', { apply: true });
ok('H2 reclaim --apply refuses to run without the stopping assertion', refused === 2, String(refused));
ok('H2 a status pass needs no assertion', commandResultCache('status', {}) === 0);
console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exitCode = 1;
