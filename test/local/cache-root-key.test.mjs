// A live result-cache root is recognized through the spelling it was recorded under (F216).
//
// The collector asked `live.has(inspection.root)` with a key it built by joining the directory it
// scans, while the live set held whatever the sandbox grant named — on Windows a lower-case drive
// letter, a trailing separator or an 8.3 short name is the same root and a different string. A root
// that was not recognized as live could be swept while its session was still using it (in practice
// the "empty" and "lock-only" states; a root holding data is never a candidate).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { cacheRootKey, comparableRootKeys, forgetCleanupRoot, markCleanupRootLive, releaseCleanupRootLive, } from '../../lib/kernel/result-cleanup-registry.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const gcSource = readFileSync(fileURLToPath(new URL('../../lib/kernel/result-cache-gc.js', import.meta.url)), 'utf8');
import { runResultCacheGc } from '../../lib/kernel/result-cache-gc.js';
const HEX = (char) => char.repeat(64);

/** A directory holding one lock-only root this process may sweep. */
function cacheDir() {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-key-'));
    const root = path.join(base, `dsh-ops-results-${HEX('a')}`);
    const shard = path.join(root, `s-${HEX('b')}`);
    fs.mkdirSync(shard, { recursive: true });
    fs.writeFileSync(path.join(shard, 'lock'), '');
    const old = new Date(Date.now() - 3600_000);
    for (const target of [path.join(shard, 'lock'), shard, root])
        fs.utimesSync(target, old, old);
    return { base, root };
}

/** The same root written the way another part of the host might write it. */
function variant(root) {
    const lowered = /^[A-Za-z]:/u.test(root) ? root.charAt(0).toLowerCase() + root.slice(1) : root;
    return lowered + path.sep;
}

function sweep(base) {
    const removed = [];
    const report = runResultCacheGc({
        dir: base,
        scope: 'all',
        apply: true,
        writersStopped: true,
        now: Date.now(),
        budget: { sweepEnabled: true, maxAgeMs: 0, maxRoots: 0, maxTotalBytes: 0 },
        remove: (inspection) => removed.push(inspection.name),
        complete: () => { },
    });
    return { report, removed };
}

test('a trailing separator and the drive-letter case do not name a different root', () => {
    const root = path.join(os.tmpdir(), 'dsh-ops-results-' + HEX('c'));
    assert.equal(cacheRootKey(root + path.sep), cacheRootKey(root));
    assert.equal(cacheRootKey(root + path.sep + path.sep), cacheRootKey(root));
    assert.equal(cacheRootKey('c:\\Temp\\dsh-ops-results-x', 'win32'), cacheRootKey('C:\\Temp\\dsh-ops-results-x', 'win32'));
    // A drive root keeps its separator: "C:\\" is not "C:".
    assert.equal(cacheRootKey('c:\\', 'win32'), 'C:\\');
    assert.equal(cacheRootKey('', 'win32'), '');
});

test('the recorded spellings of one existing root are all the same directory', () => {
    const { base, root } = cacheDir();
    try {
        const keys = comparableRootKeys(root);
        assert.ok(keys.length >= 1);
        assert.equal(keys[0], cacheRootKey(root));
        assert.equal(new Set(keys).size, keys.length, 'no duplicated spelling');
        assert.ok(keys.every((key) => key !== ''));
        // The directory itself resolves to the same key it was recorded under.
        assert.ok(comparableRootKeys(fs.realpathSync(root)).includes(cacheRootKey(root)));
        assert.equal(comparableRootKeys(path.join(base, 'missing')).length, 1);
    }
    finally {
        fs.rmSync(base, { recursive: true, force: true });
    }
});

test('a live root recorded in another spelling is not swept', () => {
    const { base, root } = cacheDir();
    try {
        // What the old comparison did: one Set holding the spelling the grant used, asked about the
        // spelling the collector joins. These are the same directory and different strings.
        const recorded = variant(root);
        assert.notEqual(recorded, root);
        assert.equal(new Set([recorded]).has(root), false);
        markCleanupRootLive(recorded);
        const { report, removed } = sweep(base);
        assert.equal(report.states.live, 1, JSON.stringify(report.states));
        assert.deepEqual(removed, []);
        assert.ok(fs.existsSync(root), 'the live root is still on disk');
    }
    finally {
        forgetCleanupRoot(variant(root));
        fs.rmSync(base, { recursive: true, force: true });
    }
});

test('the same root is a candidate once this process releases it', () => {
    const { base, root } = cacheDir();
    try {
        markCleanupRootLive(variant(root));
        releaseCleanupRootLive(variant(root));
        const { report, removed } = sweep(base);
        assert.equal(report.states.live, 0, JSON.stringify(report.states));
        assert.deepEqual(removed, [path.basename(root)], 'lock-only roots are the ones a sweep may take');
    }
    finally {
        forgetCleanupRoot(variant(root));
        fs.rmSync(base, { recursive: true, force: true });
    }
});

test('both comparisons in the collector go through the shared key', () => {
    assert.match(gcSource, /live\.has\(key\)/u, 'the live check must use the canonical key');
    assert.match(gcSource, /const key = cacheRootKey\(inspection\.root\);/u);
    assert.match(gcSource, /owned\.has\(cacheRootKey\(path\.join\(candidate\.parent, candidate\.name\)\)\)/u);
    assert.match(gcSource, /owned\.has\(keyOf\.get\(inspection\)/u);
    assert.doesNotMatch(gcSource, /live\.has\(inspection\.root\)/u, 'the raw join must not be compared');
    assert.doesNotMatch(gcSource, /owned\.has\(inspection\.root\)/u);
});

test('without the live record the root is swept, so the test can see the difference', () => {
    const { base, root } = cacheDir();
    try {
        const { report, removed } = sweep(base);
        assert.equal(report.states.live, 0, JSON.stringify(report.states));
        assert.deepEqual(removed, [path.basename(root)]);
    }
    finally {
        fs.rmSync(base, { recursive: true, force: true });
    }
});
