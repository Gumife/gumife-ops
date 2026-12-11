/// The per-path fence check used to canonicalise all thirteen denied locations on every call:
/// that is where a file call spent more time than in everything else the plugin does. The
/// list is memoised per environment now, so one check costs one `realpath`, not fourteen.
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
credentialRoots({ home, env: {} });
calls = 0;
const existing = 'E:/deepseek-workspace/dsh-ops-local/package.json';
for (let i = 0; i < 5; i += 1)
    assert.equal(credentialPath(existing, { home, env: {} }).denied, false);
assert.ok(calls <= 6, `one realpath per check, got ${calls} — the location list must come from the memo`);
assert.ok(calls >= 5, `each check still canonicalises its own target, got ${calls}`);
assert.equal(credentialPath(`${home}/.ssh/id_rsa`, { home, env: {} }).denied, true);
fs.realpathSync.native = native;
console.log('credential path memo: ' + calls + ' realpath call(s) for six checks');