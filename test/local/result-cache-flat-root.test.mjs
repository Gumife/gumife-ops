// The Windows sandbox grant keeps one session's cache flat: snapshots sit directly in
// `s-<nonce>` with no shard level. The collector only knew the POSIX `dsh-ops-results-<key>`
// naming, so `dsh-ops result-cache status` reported 0 roots while the directory held data —
// blind, right after the storage grant came back to life.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runResultCacheGc } from '../../lib/kernel/result-cache-gc.js';

const hex = (c) => c.repeat(64);
const SNAPSHOT = 'c35680dc-24f1-42eb-9598-05529729b10d.json';
const budget = { sweepEnabled: true, maxAgeMs: 0, maxRoots: 0, maxTotalBytes: 0 };

function fixture() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-flat-'));
    return { dir, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('a flat s-<nonce> root is counted, with its bytes and state', () => {
    const { dir, done } = fixture();
    try {
        const root = path.join(dir, 's-' + hex('a'));
        fs.mkdirSync(root, { recursive: true });
        fs.writeFileSync(path.join(root, 'lock'), '');
        fs.writeFileSync(path.join(root, SNAPSHOT), 'x'.repeat(2048));
        const report = runResultCacheGc({ dir, budget });
        assert.equal(report.roots, 1, 'the flat root is visible: ' + JSON.stringify(report.states));
        assert.equal(report.states.data, 1);
        assert.ok(report.totalBytes >= 2048, 'its bytes are counted: ' + report.totalBytes);
        assert.equal(report.reclaimable, 0, 'data is never swept, only purged');
    }
    finally { done(); }
});

test('a lock-only flat root needs the writersStopped assertion, then it is reclaimed', () => {
    const { dir, done } = fixture();
    try {
        const root = path.join(dir, 's-' + hex('b'));
        fs.mkdirSync(root, { recursive: true });
        fs.writeFileSync(path.join(root, 'lock'), '');
        const kept = runResultCacheGc({ dir, budget, apply: true });
        assert.equal(kept.removed, 0, 'a lock holder may still be live: ' + JSON.stringify(kept.details));
        assert.ok(fs.existsSync(root));
        const swept = runResultCacheGc({ dir, budget, apply: true, writersStopped: true });
        assert.equal(swept.removed, 1, JSON.stringify(swept.details));
        assert.ok(!fs.existsSync(root), 'the flat root is gone');
    }
    finally { done(); }
});

test('an unexpected file inside a flat root makes the whole root unknown, never removed', () => {
    const { dir, done } = fixture();
    try {
        const root = path.join(dir, 's-' + hex('c'));
        fs.mkdirSync(root, { recursive: true });
        fs.writeFileSync(path.join(root, 'notes.txt'), 'mine');
        const report = runResultCacheGc({ dir, budget, apply: true, writersStopped: true });
        assert.equal(report.states.unknown, 1, JSON.stringify(report.states));
        assert.equal(report.removed, 0);
        assert.ok(fs.existsSync(root), 'a root it cannot account for is left alone');
    }
    finally { done(); }
});
// The configured directory is normally `<temp>` itself, and the grant sits one level down:
// `<temp>/dsh-nXXXXX/s-<nonce>`. Walking only the top level reported zero roots while the data
// was one directory away — the same blindness, one layer deeper.
test('a cache root inside a sandbox grant directory is counted too', () => {
    const { dir, done } = fixture();
    try {
        const grant = path.join(dir, 'dsh-nAB12CD');
        const root = path.join(grant, 's-' + hex('c'));
        fs.mkdirSync(root, { recursive: true });
        fs.writeFileSync(path.join(root, SNAPSHOT), 'x'.repeat(4096));
        const report = runResultCacheGc({ dir, budget });
        assert.equal(report.roots, 1, 'the nested root is visible: ' + JSON.stringify(report.states));
        assert.equal(report.states.data, 1);
        assert.ok(report.totalBytes >= 4096, 'its bytes are counted: ' + report.totalBytes);
        assert.equal(report.reclaimable, 0);
    }
    finally { done(); }
});

test('another component\'s dsh-niubash-* directory is not treated as a grant', () => {
    const { dir, done } = fixture();
    try {
        const foreign = path.join(dir, 'dsh-niubash-LBofX0', 's-' + hex('d'));
        fs.mkdirSync(foreign, { recursive: true });
        fs.writeFileSync(path.join(foreign, SNAPSHOT), 'x'.repeat(1024));
        const report = runResultCacheGc({ dir, budget });
        assert.equal(report.roots, 0, 'a foreign layout stays invisible: ' + JSON.stringify(report.states));
        assert.equal(report.scanned, 0);
    }
    finally { done(); }
});
