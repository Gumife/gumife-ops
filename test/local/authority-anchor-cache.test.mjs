/// The anchors are the workspace root and the configured write roots: a handful of paths every
/// file call re-resolved with `realpathSync`. They are cached now, so a repeated call does not
/// touch the filesystem again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { anchoredPath, canonicalAnchor } from '../../lib/authority-paths.js';

const real = fs.realpathSync;
const native = real.native;
let calls = 0;
fs.realpathSync.native = (...args) => {
    calls += 1;
    return native.apply(real, args);
};
const anchor = 'E:/deepseek-workspace';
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