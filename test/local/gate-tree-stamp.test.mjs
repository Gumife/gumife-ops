/** A verdict that names the commit it judged: the digest binds, the stamp answers readers. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stateStamp, workspaceDigest } from '../../lib/delivery-gate/gate.js';
import { createGateLog } from '../../lib/delivery-gate/verdict-log.js';

const OID = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);

test('a real oid yields a head and a stable tree fingerprint', () => {
    const stamp = stateStamp(OID + '\u0000# branch.head main\n');
    assert.equal(stamp?.head, OID);
    assert.match(String(stamp?.tree), /^[0-9a-f]{16}$/);
    assert.deepEqual(stateStamp(OID + '\u0000# branch.head main\n'), stamp);
    assert.notEqual(stateStamp(OID + '\u0000# branch.head main\n1 .M N... file\n').tree, stamp.tree);
    assert.notEqual(stateStamp(OTHER + '\u0000# branch.head main\n').head, stamp.head);
});

test('a placeholder or malformed state yields no stamp', () => {
    // The digest tests inject states like HEAD-A; a ledger naming that as a commit would lie.
    assert.equal(stateStamp('HEAD-A\u0000clean'), undefined);
    assert.equal(stateStamp(OID), undefined);
    assert.equal(stateStamp(''), undefined);
    assert.equal(stateStamp(undefined), undefined);
});

test('the digest carries the stamp exactly when git answered', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-stamp-'));
    const script = join(dir, 'verify.sh');
    writeFileSync(script, 'exit 0\n');
    try {
        const stamped = workspaceDigest({ script, cwd: dir, git: () => OID + '\u0000clean' });
        assert.equal(stamped.scope, 'script+git');
        assert.equal(stamped.head, OID);
        assert.match(String(stamped.tree), /^[0-9a-f]{16}$/);
        const bare = workspaceDigest({ script, cwd: dir, git: () => null });
        assert.equal(bare.scope, 'script');
        assert.equal(bare.head, undefined);
        assert.equal(bare.tree, undefined);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the ledger keeps the stamp and drops fields outside the shape', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-stamp-log-'));
    const file = join(dir, 'verdicts.jsonl');
    try {
        const log = createGateLog({ target: file });
        assert.equal(log.record({ verdict: 'pass', digest: 'd'.repeat(64), head: OID, tree: 'c'.repeat(16), durationMs: 900 }), true);
        // The write path is a whitelist, not a validator: an unknown field is dropped, not
        // refused, so a caller that adds one loses it silently rather than losing the record.
        assert.equal(log.record({ verdict: 'pass', head: OID, junk: 'no' }), true);
        const rows = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
        assert.equal(rows.length, 2);
        assert.equal(rows[0].head, OID);
        assert.equal(rows[0].tree, 'c'.repeat(16));
        assert.equal(rows[1].head, OID);
        for (const row of rows) assert.equal(row.junk, undefined);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
