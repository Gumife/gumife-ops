// `lib/shells/spill-retention.js` deletes files and had no test. These cases drive the real
// filesystem through the module seams and pin the three claims its docs make: the window is
// strictly older-than, the budget evicts oldest first, and retentionDays 0 never deletes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sweepSpills, inspectSpills } from '../../lib/shells/spill-retention.js';

const DAY = 24 * 60 * 60 * 1000;

/** A ledger seam that records what the pass asked it to forget. */
function ledgerOf(paths) {
    const forgotten = [];
    const failures = [];
    return {
        entries: () => paths.map((path) => ({ path, pid: process.pid })),
        forget: (list) => { forgotten.push(...list); },
        noteFailures: (list) => { failures.push(...list); },
        degraded: () => false,
        forgotten,
        failures,
    };
}

function fixture(agesMs) {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-subprocess-'));
    const files = agesMs.map((age, index) => {
        const file = join(dir, `dsh-subprocess-${process.pid}-${index}-${String(index).padStart(12, 'a')}-stdout.log`);
        writeFileSync(file, 'x'.repeat(100));
        const when = new Date(Date.now() - age);
        utimesSync(file, when, when);
        return file;
    });
    return { dir, files };
}

test('the window is strictly older-than and the budget takes the oldest first', () => {
    const { dir, files } = fixture([3 * DAY, 60 * 60 * 1000, 0]);
    const ledger = ledgerOf(files);
    try {
        const report = sweepSpills({ config: { retentionDays: 1, totalBudgetMiB: 256, sweepEnabled: true }, ledger, now: Date.now() });
        assert.equal(report.deleted.length, 1, JSON.stringify(report));
        assert.equal(report.deleted[0], files[0]);
        assert.equal(existsSync(files[0]), false, "the expired spill was not removed");
        assert.equal(existsSync(files[1]), true, "a spill inside the window was removed");
        assert.equal(existsSync(files[2]), true);
        assert.deepEqual(ledger.forgotten, [files[0]]);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('retentionDays 0 reports and never deletes, even with a budget set', () => {
    const { dir, files } = fixture([30 * DAY]);
    const ledger = ledgerOf(files);
    try {
        const report = sweepSpills({ config: { retentionDays: 0, totalBudgetMiB: 1, sweepEnabled: true }, ledger, now: Date.now() });
        assert.equal(report.deleted.length, 0, JSON.stringify(report));
        assert.equal(report.planned, 0);
        assert.equal(existsSync(files[0]), true, "a 30-day-old spill was removed with retention disabled");
        assert.deepEqual(ledger.forgotten, []);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the budget evicts the oldest files until the retained bytes fit', () => {
    const { dir, files } = fixture([3 * 60 * 60 * 1000, 2 * 60 * 60 * 1000, 60 * 60 * 1000]);
    const ledger = ledgerOf(files);
    try {
        // 300 bytes retained, 250 allowed: one 100-byte eviction brings it under.
        const report = inspectSpills({ config: { retentionDays: 30, totalBudgetMiB: 250 / (1024 * 1024), sweepEnabled: true }, ledger, now: Date.now() });
        assert.equal(report.planned, 1, JSON.stringify(report));
        assert.equal(report.plannedBytes, 100);
        assert.deepEqual(report.deleted, []);
        assert.equal(report.existingFiles, 3);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
test('a file whose mtime is exactly the window old is kept', () => {
    const now = Date.now();
    const { dir, files } = fixture([DAY]);
    // fixture() stamps from Date.now(); restamp precisely against this test clock.
    const when = new Date(now - DAY);
    utimesSync(files[0], when, when);
    const ledger = ledgerOf(files);
    try {
        const report = inspectSpills({ config: { retentionDays: 1, totalBudgetMiB: 256, sweepEnabled: true }, ledger, now });
        assert.equal(report.expiredFiles, 0, "a file exactly at the cutoff counted as expired");
        assert.equal(report.planned, 0);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
