// The anchor cache holds 64 entries. Eviction used to drop the oldest insertion, so the anchors a
// session touches on every call were the first ones a busy cache discarded — each discard costs a
// realpath. These assertions pin which key leaves when the cap is reached.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalAnchor } from '../../lib/authority-paths.js';

test('the anchor cache drops the least recently used entry, not the oldest insertion', () => {
    const base = mkdtempSync(join(tmpdir(), 'ops-lru-'));
    const real = realpathSync.native;
    let calls = 0;
    realpathSync.native = (value) => { calls += 1; return real(value); };
    try {
        const dirs = [];
        for (let i = 0; i < 70; i += 1) {
            const dir = join(base, 'd' + String(i).padStart(2, '0'));
            mkdirSync(dir);
            dirs.push(dir);
        }
        // Fill the 64-entry cap, then touch the first one so it becomes the most recently used.
        for (let i = 0; i < 64; i += 1) canonicalAnchor(dirs[i]);
        const filled = calls;
        canonicalAnchor(dirs[0]);
        assert.equal(calls, filled, 'the first anchor is served from the cache');
        // One more distinct anchor forces exactly one eviction.
        canonicalAnchor(dirs[64]);
        canonicalAnchor(dirs[0]);
        assert.equal(calls, filled + 1, 'the recently used anchor survived the eviction');
        canonicalAnchor(dirs[1]);
        assert.equal(calls, filled + 2, 'the anchor that went unused was the one dropped');
    }
    finally {
        realpathSync.native = real;
        rmSync(base, { recursive: true, force: true });
    }
});
