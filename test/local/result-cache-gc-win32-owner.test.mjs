// The sweep classifies a root as possible-to-remove only when it can prove the entry is this
// user's private file. On Windows that proof never arrived: lstat reports the fixed 0o666/0o777
// image of a mode NTFS does not have, so `mode & 0o077` was always non-zero and every root was
// filed as someone else's — the collector ran, reported, and could never remove anything.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { privateOwner, runResultCacheGc } = await import('../../lib/kernel/result-cache-gc.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};
const entry = (mode, uid) => ({ isSymbolicLink: () => false, mode, uid });
const symlink = (mode, uid) => ({ isSymbolicLink: () => true, mode, uid });

console.log('windows: no POSIX bits, so the mode is not a fact to test');
check('a 0o777 directory is still this user\'s own', privateOwner(entry(0o40777, 0), { platform: 'win32' }) === true);
check('a 0o666 file is still this user\'s own', privateOwner(entry(0o100666, 0), { platform: 'win32' }) === true);
check('a symlink is rejected there too', privateOwner(symlink(0o40777, 0), { platform: 'win32' }) === false);
check('the uid is not consulted on windows', privateOwner(entry(0o40777, 99999), { platform: 'win32', uid: 0 }) === true);

console.log('posix: the rule the native cache enforces is unchanged');
check('0o700 is private', privateOwner(entry(0o40700, 1000), { platform: 'linux', uid: 1000 }) === true);
check('a group-readable directory is not', privateOwner(entry(0o40750, 1000), { platform: 'linux', uid: 1000 }) === false);
check('a world-readable directory is not', privateOwner(entry(0o40755, 1000), { platform: 'linux', uid: 1000 }) === false);
check('another user\'s private directory is not', privateOwner(entry(0o40700, 1001), { platform: 'linux', uid: 1000 }) === false);
check('a symlink is rejected there too', privateOwner(symlink(0o40700, 1000), { platform: 'linux', uid: 1000 }) === false);
check('no getuid (windows-shaped runtime on posix names) falls back to the mode alone',
    privateOwner(entry(0o40700, 1001), { platform: 'freebsd', uid: undefined }) === true);

console.log('a real root on this host is now inspectable and reclaimable');
{
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-gc-owner-'));
    const hex = (char) => char.repeat(64);
    const rootName = `dsh-ops-results-${hex('a')}`;
    const shardName = `s-${hex('b')}`;
    const shard = path.join(base, rootName, shardName);
    fs.mkdirSync(shard, { recursive: true });
    fs.writeFileSync(path.join(shard, 'lock'), '');
    const old = new Date(Date.now() - 3600_000);
    fs.utimesSync(path.join(shard, 'lock'), old, old);
    fs.utimesSync(shard, old, old);
    fs.utimesSync(path.join(base, rootName), old, old);
    const removed = [];
    const report = runResultCacheGc({
        dir: base,
        scope: 'all',
        apply: true,
        writersStopped: true,
        now: Date.now(),
        budget: { sweepEnabled: true, maxAgeMs: 0, maxRoots: 0, maxTotalBytes: 0 },
        remove: (inspection) => removed.push(inspection.name),
        complete: () => {},
    });
    check('the root is recognized as lock-only, not as foreign', report.states['lock-only'] === 1,
        JSON.stringify(report.states));
    check('nothing is filed as unknown', report.states.unknown === 0, JSON.stringify(report.details[0]));
    check('the detail no longer carries foreign-owner',
        report.details[0]?.reason !== 'foreign-owner', report.details[0]?.reason);
    check('it is selected for removal', report.reclaimable === 1 && removed.length === 1,
        JSON.stringify({ reclaimable: report.reclaimable, removed }));
    check('the removal went through the injected remover', report.removed === 1, String(report.removed));
    fs.rmSync(base, { recursive: true, force: true });
}

console.log('a lock-only root still waits for the writers-stopped assertion');
{
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-gc-owner-'));
    const hex = (char) => char.repeat(64);
    const shard = path.join(base, `dsh-ops-results-${hex('c')}`, `s-${hex('d')}`);
    fs.mkdirSync(shard, { recursive: true });
    fs.writeFileSync(path.join(shard, 'lock'), '');
    const report = runResultCacheGc({
        dir: base, scope: 'all', apply: true, now: Date.now(),
        budget: { sweepEnabled: true, maxAgeMs: 0, maxRoots: 0, maxTotalBytes: 0 },
        remove: () => { throw new Error('must not be asked'); },
        complete: () => {},
    });
    check('it is not offered without the assertion', report.reclaimable === 0, String(report.reclaimable));
    check('the reason names the lock holder', report.details[0]?.reason === 'lock-holder-may-still-be-live',
        report.details[0]?.reason);
    fs.rmSync(base, { recursive: true, force: true });
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
