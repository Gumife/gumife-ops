/// Two caches keep the fence cheap, and both are pinned here by counting `realpath`.
///
/// The denied locations used to be recomputed inside the per-path check (fourteen
/// `realpath` calls per check), and the canonical form of the checked path was recomputed
/// every time even though an agent re-tests the same handful of paths continuously.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { credentialPath, credentialRoots } from '../../lib/credential-policy.js';

const real = fs.realpathSync;
const native = real.native;
let calls = 0;
fs.realpathSync.native = (...args) => {
    calls += 1;
    return native.apply(real, args);
};

const home = 'C:/Users/memo-path';
const REPO_ROOT = path.resolve(new URL('../../', import.meta.url).pathname.replace(/^\//, ''));
const root = REPO_ROOT + '/';
credentialRoots({ home, env: {} });

// Distinct paths: each check canonicalises its own target once, never the location list.
calls = 0;
for (const rel of ['package.json', 'README.md', 'docs/CHANGELOG.md', 'bin/dsh-ops.mjs', 'lib/credential-policy.js'])
    assert.equal(credentialPath(root + rel, { home, env: {} }).denied, false);
assert.ok(calls <= 6, `one realpath per distinct check, got ${calls} — the location list must come from the memo`);
assert.ok(calls >= 5, `each distinct path still canonicalises itself, got ${calls}`);

// The same path six times: every check canonicalises itself. There used to be a cache here,
// keyed on a fingerprint of the path chain, and it could not see a directory junction on
// Windows (lstat reports a junction with the target's inode, size and times). A directory
// swapped for a junction into .ssh left the fingerprint identical and the old answer alive,
// which the case further down now pins. One realpath per check is the price of that not
// happening again.
const once = root + 'package.json';
calls = 0;
for (let i = 0; i < 6; i += 1)
    assert.equal(credentialPath(once, { home, env: {} }).denied, false);
assert.equal(calls, 6, `every check canonicalises its own path, got ${calls}`);

// The fence still refuses a credential location, cached or not.
assert.equal(credentialPath(`${home}/.ssh/id_rsa`, { home, env: {} }).denied, true);
assert.equal(credentialPath(`${home}/.ssh/id_rsa`, { home, env: {} }).denied, true);
fs.realpathSync.native = native;
console.log('credential path memo: ' + calls + ' realpath call(s) for the repeated path');

// A memoised "not a credential path" answer must not survive the path becoming a link into the
// fence: the whole point of the memo is to be cheaper, never to be stale.
const fenceBase = fs.mkdtempSync(join(tmpdir(), 'ops-fence-refresh-'));
const homeDir = join(fenceBase, 'home');
fs.mkdirSync(homeDir);
fs.mkdirSync(join(homeDir, '.ssh'));
const cacheDir = join(homeDir, '.cache');
const underCache = join(cacheDir, 'notes.txt');
let fenced = true;
try {
    fs.mkdirSync(cacheDir);
    assert.equal(credentialPath(underCache, { home: homeDir, env: {} }).denied, false, 'a plain .cache path is not a credential');
    fs.rmSync(cacheDir, { recursive: true, force: true });
    fs.symlinkSync(join(homeDir, '.ssh'), cacheDir, 'junction');
    assert.equal(credentialPath(underCache, { home: homeDir, env: {} }).denied, true, 'the path now resolves into .ssh and must be re-judged');
}
catch (error) {
    if (error?.code !== 'EPERM') throw error;
    fenced = false;
    console.log('credential freshness: junction unavailable here, skipped');
}
finally {
    fs.rmSync(fenceBase, { recursive: true, force: true });
}