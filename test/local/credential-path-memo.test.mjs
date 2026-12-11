/// Two caches keep the fence cheap, and both are pinned here by counting `realpath`.
///
/// The denied locations used to be recomputed inside the per-path check (fourteen
/// `realpath` calls per check), and the canonical form of the checked path was recomputed
/// every time even though an agent re-tests the same handful of paths continuously.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { credentialPath, credentialRoots } from '../../lib/credential-policy.js';

const real = fs.realpathSync;
const native = real.native;
let calls = 0;
fs.realpathSync.native = (...args) => {
    calls += 1;
    return native.apply(real, args);
};

const home = 'C:/Users/memo-path';
const root = 'E:/deepseek-workspace/dsh-ops-local/';
credentialRoots({ home, env: {} });

// Distinct paths: each check canonicalises its own target once, never the location list.
calls = 0;
for (const rel of ['package.json', 'README.md', 'docs/CHANGELOG.md', 'bin/dsh-ops.mjs', 'lib/credential-policy.js'])
    assert.equal(credentialPath(root + rel, { home, env: {} }).denied, false);
assert.ok(calls <= 6, `one realpath per distinct check, got ${calls} — the location list must come from the memo`);
assert.ok(calls >= 5, `each distinct path still canonicalises itself, got ${calls}`);

// The same path twice: the second check is answered from the canonical cache.
const once = root + 'package.json';
credentialPath(once, { home, env: {} });
calls = 0;
for (let i = 0; i < 5; i += 1)
    assert.equal(credentialPath(once, { home, env: {} }).denied, false);
assert.equal(calls, 0, `a repeated path must not be canonicalised again, got ${calls}`);

// The fence still refuses a credential location, cached or not.
assert.equal(credentialPath(`${home}/.ssh/id_rsa`, { home, env: {} }).denied, true);
assert.equal(credentialPath(`${home}/.ssh/id_rsa`, { home, env: {} }).denied, true);
fs.realpathSync.native = native;
console.log('credential path memo: ' + calls + ' realpath call(s) for the repeated path');