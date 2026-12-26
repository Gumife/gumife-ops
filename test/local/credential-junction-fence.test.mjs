import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { credentialPath } from '../../lib/credential-policy.js';

// The fence resolves with `realpathSync.native` on purpose: the plain call does not follow a
// directory junction on Windows, so an alias would launder a credential path. Every other test
// in this file's neighbourhood uses plain directories, which both calls agree about -- swapping
// the implementation for the plain one kept them all green. This one disagrees, so the choice
// stops being invisible.
test('a junction into a denied location is resolved through, not around', (t) => {
    const home = mkdtempSync(path.join(tmpdir(), 'credential-junction-'));
    const real = path.join(home, '.ssh');
    mkdirSync(real);
    const alias = path.join(home, 'innocent');
    try {
        symlinkSync(real, alias, 'junction');
    }
    catch {
        t.skip('this machine cannot create a junction');
        rmSync(home, { recursive: true, force: true });
        return;
    }
    try {
        // The leaf name is deliberately one the filename patterns do not know: with a resolvable
        // alias it is the *directory* that has to deny, and that is the only part `realpathSync.native`
        // differs on. A name like `id_rsa` would be caught by the pattern even if the junction
        // laundered the path, which is how the first version of this test stayed green either way.
        const verdict = credentialPath(path.join(alias, 'notes.txt'), { home, env: {} });
        assert.equal(verdict.denied, true, 'an alias must not launder a denied credential directory');
    }
    finally {
        rmSync(home, { recursive: true, force: true });
    }
});

test('a plain directory of the same name shape is left alone', (t) => {
    const home = mkdtempSync(path.join(tmpdir(), 'credential-plain-'));
    mkdirSync(path.join(home, '.ssh'));
    try {
        assert.equal(credentialPath(path.join(home, '.ssh', 'id_rsa'), { home, env: {} }).denied, true);
        assert.equal(credentialPath(path.join(home, 'notes.txt'), { home, env: {} }).denied, false);
    }
    finally {
        rmSync(home, { recursive: true, force: true });
    }
});
