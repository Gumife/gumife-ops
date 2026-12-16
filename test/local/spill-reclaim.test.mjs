// Result spills used to land in the session write fence, where no command could remove them.
// These cases pin the move: the spill has its own directory, an ownership row names it, and
// one explicit command removes only the files older than the retention age.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CACHE_KINDS, SPILL_RETENTION_MS, cacheInventory, cacheReclaim } from '../../lib/cli/cache-reclaim.js';
import { RESOURCES } from '../../lib/disk/ownership.js';
import { SPILL_DIR_PREFIX, spillDir } from '../../lib/session-temp.js';

const DAY = 24 * 60 * 60 * 1000;

function fixture() {
    const base = mkdtempSync(path.join(tmpdir(), 'dsh-ops-spill-test-'));
    const home = path.join(base, 'home');
    const temp = path.join(base, 'temp');
    mkdirSync(home, { recursive: true });
    mkdirSync(temp, { recursive: true });
    const aged = path.join(temp, SPILL_DIR_PREFIX + 'a'.repeat(16));
    const young = path.join(temp, SPILL_DIR_PREFIX + 'b'.repeat(16));
    mkdirSync(aged);
    mkdirSync(young);
    const oldFile = path.join(aged, 'spill-' + '1'.repeat(12) + '.json');
    const newFile = path.join(young, 'spill-' + '2'.repeat(12) + '.json');
    writeFileSync(oldFile, 'x'.repeat(100));
    writeFileSync(newFile, 'y'.repeat(50));
    return { base, home, temp, oldFile, newFile };
}

test('the spill kind is part of the reclaim vocabulary', () => {
    assert.ok(CACHE_KINDS.includes('spill-result'));
    assert.equal(SPILL_RETENTION_MS, 7 * DAY);
});

test('the ownership row matches the directory the writer uses', () => {
    const row = RESOURCES.find((entry) => entry.id === 'R14');
    assert.ok(row, "R14 must exist");
    assert.equal(row.action, 'explicit-command');
    assert.equal(row.category, 'renewable');
    const [source] = row.resolve({ tempRoot: '/tmp', home: '/home', workspace: '/workspace', config: { status: { includeRepository: false } } });
    const name = path.basename(spillDir('any-session', '/tmp'));
    assert.equal(source.match.test(name), true, 'the row pattern drifted from the writer prefix');
    assert.equal(source.match.test('dsh-ops-spill-nope'), false);
});

test('only a spill past the retention age is reclaimable', () => {
    const { base, home, temp, oldFile, newFile } = fixture();
    try {
        const now = Date.now();
        const old = (now - 8 * DAY) / 1000;
        utimesSync(oldFile, old, old);
        const rows = cacheInventory({ home, roots: [], tmpRoot: temp, now }).items.filter((item) => item.kind === 'spill-result');
        assert.equal(rows.length, 2, JSON.stringify(rows.map((row) => row.decision)));
        assert.equal(rows.find((row) => row.path === oldFile).decision, 'reclaimable');
        assert.equal(rows.find((row) => row.path === newFile).decision, 'kept');
        assert.match(rows.find((row) => row.path === newFile).detail, /retention age/u);
    }
    finally {
        rmSync(base, { recursive: true, force: true });
    }
});

test('a preview deletes nothing and the explicit command removes only the aged spill', () => {
    const { base, home, temp, oldFile, newFile } = fixture();
    try {
        const now = Date.now();
        const old = (now - 8 * DAY) / 1000;
        utimesSync(oldFile, old, old);
        const preview = cacheReclaim({ home, roots: [], tmpRoot: temp, now, kinds: ['spill-result'], dryRun: true, log: () => { } });
        assert.equal(preview.deletedBytes, 0);
        assert.equal(existsSync(oldFile), true, 'a preview removed a file');
        const applied = cacheReclaim({ home, roots: [], tmpRoot: temp, now, kinds: ['spill-result'], apply: true, allHostsStopped: true, log: () => { } });
        assert.equal(applied.deletedBytes, 100);
        assert.equal(applied.errors, 0);
        assert.equal(existsSync(oldFile), false, "the aged spill survived");
        assert.equal(existsSync(newFile), true, "a spill younger than the retention age was removed");
    }
    finally {
        rmSync(base, { recursive: true, force: true });
    }
});

test('a directory that only looks like a spill directory is ignored', () => {
    const base = mkdtempSync(path.join(tmpdir(), 'dsh-ops-spill-lookalike-'));
    try {
        const home = path.join(base, 'home');
        mkdirSync(home, { recursive: true });
        const lookalike = path.join(base, SPILL_DIR_PREFIX + 'not-hex');
        mkdirSync(lookalike);
        writeFileSync(path.join(lookalike, 'spill-aaaaaaaaaaaa.json'), 'x');
        const rows = cacheInventory({ home, roots: [], tmpRoot: base, now: Date.now() }).items.filter((item) => item.kind === 'spill-result');
        assert.deepEqual(rows, []);
    }
    finally {
        rmSync(base, { recursive: true, force: true });
    }
});
