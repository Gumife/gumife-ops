/// The anchors are the workspace root and the configured write roots: a handful of paths every
/// file call re-resolved with `realpathSync`. They are cached now, so a repeated call does not
/// touch the filesystem again.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { anchoredPath, canonicalAnchor } from '../../lib/authority-paths.js';

const real = fs.realpathSync;
const native = real.native;
let calls = 0;
fs.realpathSync.native = (...args) => {
    calls += 1;
    return native.apply(real, args);
};
const REPO_ROOT = path.resolve(new URL('../../', import.meta.url).pathname.replace(/^\//, ''));
const WORKSPACE_ROOT = path.dirname(REPO_ROOT);
const anchor = WORKSPACE_ROOT;
const first = canonicalAnchor(anchor);
const afterFirst = calls;
assert.ok(afterFirst >= 1, 'the first call resolves the anchor');
for (let i = 0; i < 5; i += 1)
    assert.equal(canonicalAnchor(anchor), first);
assert.equal(calls, afterFirst, `a repeated anchor must come from the cache, got ${calls} calls`);
const target = anchor + '/dsh-ops-local/package.json';
const anchored = anchoredPath(target, [anchor]);
assert.equal(calls, afterFirst, 'resolving a path through a cached anchor adds no realpath');
assert.equal(anchored, join(first, 'dsh-ops-local', 'package.json'), 'the anchored path is the canonical anchor plus the relative part');
fs.realpathSync.native = native;
console.log('anchor cache: ' + calls + ' realpath call(s) for six resolutions');

// The anchors decide both the write roots and the containment check, so an anchor served from
// the cache after its path began pointing elsewhere lets a write land outside the workspace.
const linkBase = fs.mkdtempSync(join(tmpdir(), 'ops-anchor-refresh-'));
const linkPath = join(linkBase, 'linked');
const removeLink = (p) => { try { fs.unlinkSync(p); } catch { try { fs.rmdirSync(p); } catch { } } };
let linkedRoot = true;
try {
    fs.mkdirSync(join(linkBase, 'first'));
    fs.symlinkSync(join(linkBase, 'first'), linkPath, 'junction');
}
catch {
    linkedRoot = false;
}
if (linkedRoot) {
    try {
        const before = canonicalAnchor(linkPath);
        assert.equal(before, join(fs.realpathSync.native(linkBase), 'first'), 'the anchor starts at the first target');
        removeLink(linkPath);
        fs.mkdirSync(join(linkBase, 'second'));
        fs.symlinkSync(join(linkBase, 'second'), linkPath, 'junction');
        const after = canonicalAnchor(linkPath);
        assert.equal(after, join(fs.realpathSync.native(linkBase), 'second'), 'an anchor whose path now points elsewhere must be re-resolved');
    }
    finally {
        try { removeLink(linkPath); } catch { /* junction */ }
        fs.rmSync(linkBase, { recursive: true, force: true });
    }
}
else
    console.log('anchor freshness: junction unavailable here, skipped');