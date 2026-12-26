// L11 (a record whose directory is gone must be dropped) and L22 (a failure message that
// printed the helper's source instead of its result).

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { planPendingSweep, readPendingRecords, recordPendingScratch, sweepPendingScratch, pendingRoot } =
    await import('../../lib/cli/pending-scratch.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

// Resolved once: the record and the sweep hand back canonical paths, and on a host whose temp
// directory carries an 8.3 short name the literal spelling is a different string.
const home = realpathSync.native(mkdtempSync(join(os.tmpdir(), 'dsh-ops-home-')));
const tmpRoot = realpathSync.native(mkdtempSync(join(os.tmpdir(), 'dsh-ops-tmp-')));
const sha = 'a'.repeat(64);
const scratch = join(tmpRoot, 'dsh-ops-bash-abc123');
mkdirSync(scratch);
writeFileSync(join(scratch, 'payload.tgz'), 'bytes');

const recorded = recordPendingScratch({ root: pendingRoot(home), kind: 'bash', pinSha256: sha, scratch, reason: 'the download did not complete' });
check('the record measures the directory it names', recorded.bytes === 5 && recorded.scratch === scratch);

console.log('L11 a record whose directory is gone');
rmSync(scratch, { recursive: true, force: true });
{
    const plan = planPendingSweep({ home, tmpRoot });
    const item = plan.items[0];
    check('the plan calls it gone, not unverified', item?.decision === 'gone', item?.decision);
    check('the detail says the directory is absent', /gone/u.test(item?.detail ?? ''));
    const sweep = sweepPendingScratch({ home, tmpRoot });
    check('the sweep drops the record', sweep.discarded.includes(scratch) && !sweep.unverified.includes(scratch));
    check('the ledger no longer names it', readPendingRecords(pendingRoot(home)).records.length === 0);
    const again = sweepPendingScratch({ home, tmpRoot });
    check('a second sweep has nothing left to drop', again.discarded.length === 0 && again.unverified.length === 0);
    check('nothing is reported as deleted', again.removed.length === 0 && again.bytes === 0);
}

console.log('a live record still sweeps normally');
{
    const live = join(tmpRoot, 'dsh-ops-bash-live1');
    mkdirSync(live);
    writeFileSync(join(live, 'payload.tgz'), 'bytes');
    recordPendingScratch({ root: pendingRoot(home), kind: 'bash', pinSha256: sha, scratch: live, reason: 'kept' });
    const sweep = sweepPendingScratch({ home, tmpRoot, keepAgeMs: 0, keepBytes: 0, keepCount: 0 });
    check('an out-of-budget live scratch is reclaimed', sweep.removed.includes(live) && sweep.bytes === 5);
    check('its record is discarded too', readPendingRecords(pendingRoot(home)).records.length === 0);
    check('the gone path is not in the discarded list this time', !sweep.discarded.includes(live));
}

console.log('L22 a failure message prints the message, not the helper');
{
    const source = readFileSync(join(root, 'lib/cli/provision-shells.js'), 'utf8');
    check('no bare ${errorMessage} interpolation is left', !/\$\{errorMessage\}/u.test(source));
    check('the stale-version warning calls it', /could not remove the previous version \$\{stale\}: \$\{errorMessage\(error\)\}/u.test(source));
}

rmSync(home, { recursive: true, force: true });
rmSync(tmpRoot, { recursive: true, force: true });
console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
