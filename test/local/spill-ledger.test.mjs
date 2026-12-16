// The ownership ledger for host spill files, driven through its public API with a private
// DSH_HOME. It decides what the retention sweep is even allowed to consider, and had no test.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getSpillLedger } from '../../lib/shells/spill-ledger.js';

function fixture() {
    const home = mkdtempSync(join(tmpdir(), 'ops-spill-ledger-'));
    const env = { DSH_HOME: home };
    return { home, env, file: join(home, 'ops-spill-ledger.jsonl'), ledger: getSpillLedger(env) };
}

test('a settled path is recorded once and a duplicate replaces its facts', () => {
    const { home, file, ledger } = fixture();
    try {
        const target = join(home, 'dsh-subprocess-abc123', 'dsh-subprocess-1-2-abcdef012345-stdout.log');
        ledger.record({ path: target, bytes: 10, pid: 1, recordedAt: 5 });
        ledger.record({ path: target, bytes: 20, pid: 1, recordedAt: 6 });
        const entries = ledger.entries();
        assert.equal(entries.length, 1, JSON.stringify(entries));
        assert.equal(entries[0].bytes, 20);
        // `recordedAt` is the ledger clock, not the caller's number: the entry says when the
        // ledger saw it, which is what the retention sweep orders by.
        assert.equal(typeof entries[0].recordedAt, 'number');
        const lines = readFileSync(file, 'utf8').trim().split(/\n/u);
        assert.equal(lines.length >= 1, true);
        assert.equal(JSON.parse(lines.at(-1)).bytes, 20, 'the newest record is the one on disk');
    }
    finally {
        rmSync(home, { recursive: true, force: true });
    }
});

test('an argument that is not an absolute path is ignored instead of recorded', () => {
    const { home, ledger } = fixture();
    try {
        ledger.record({ path: 'relative.log', bytes: 1, pid: 1, recordedAt: 1 });
        ledger.record({ path: '', bytes: 1, pid: 1, recordedAt: 1 });
        assert.deepEqual(ledger.entries(), []);
    }
    finally {
        rmSync(home, { recursive: true, force: true });
    }
});

test('forget removes the line from the file, not only from memory', () => {
    const { home, file, ledger } = fixture();
    try {
        const one = join(home, 'a.log');
        const two = join(home, 'b.log');
        ledger.record({ path: one, bytes: 1, pid: 1, recordedAt: 1 });
        ledger.record({ path: two, bytes: 2, pid: 1, recordedAt: 2 });
        ledger.forget([one]);
        const kept = ledger.entries().map((entry) => entry.path);
        assert.deepEqual(kept, [two]);
        // Parse the lines rather than searching the raw text: JSON escapes the separators, so a
        // substring test would pass or fail for the wrong reason.
        const onDisk = readFileSync(file, 'utf8').trim().split(/\n/u).map((line) => JSON.parse(line).path);
        assert.deepEqual(onDisk, [two]);
    }
    finally {
        rmSync(home, { recursive: true, force: true });
    }
});

test('a write failure degrades to memory, keeps the entry, and names the reason', () => {
    const home = mkdtempSync(join(tmpdir(), 'ops-spill-ledger-bad-'));
    try {
        // A directory where the ledger file belongs makes every write fail.
        mkdirSync(join(home, 'ops-spill-ledger.jsonl'));
        const ledger = getSpillLedger({ DSH_HOME: home });
        const target = join(home, 'x.log');
        ledger.record({ path: target, bytes: 7, pid: 1, recordedAt: 3 });
        assert.deepEqual(ledger.entries().map((entry) => entry.path), [target]);
        const reason = ledger.degraded();
        assert.equal(typeof reason, 'string', 'a failed write must name its degradation');
    }
    finally {
        rmSync(home, { recursive: true, force: true });
    }
});
