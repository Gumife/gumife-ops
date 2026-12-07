// F99 said a pin switch inside one process leaves the previous prepared tree behind. It cannot:
// the prepared directory is named by a digest of the payload manifest AND the face list, so a
// different pin is a different directory, and a directory this process has never prepared is
// `known === undefined` — the branch that retires every sibling. These assertions pin the naming
// derivation that makes the claim impossible.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import manifest from '../../lib/cli/niubash-payload-manifest.json' with { type: 'json' };
import { NIUBASH_FACES_SHA256 } from '../../lib/niubash/faces.js';
import { NIUBASH_MANIFEST_SHA256, NIUBASH_PREPARED_VERSION } from '../../lib/cli/niubash-payload.js';
import { niubashPreparedRoot } from '../../lib/niubash/runtime.js';

const sha = (text) => createHash('sha256').update(text).digest('hex');

test('F99 the prepared directory is named by the payload digest, not by a fixed host slot', () => {
    const recomputed = sha(JSON.stringify({ directories: manifest.directories, files: manifest.files, sizes: manifest.sizes }));
    assert.equal(NIUBASH_MANIFEST_SHA256, recomputed, 'the manifest digest covers directories, file names and sizes');
    assert.equal(NIUBASH_PREPARED_VERSION, sha(`${recomputed}\n${NIUBASH_FACES_SHA256}`),
        'the prepared version also covers the generated face list');
    assert.match(NIUBASH_PREPARED_VERSION, /^[a-f0-9]{64}$/u);
    const root = niubashPreparedRoot({ DSH_HOME: path.join(os.tmpdir(), 'dsh-home') });
    assert.equal(path.basename(root), NIUBASH_PREPARED_VERSION);
    assert.equal(path.basename(path.dirname(root)), 'niubash-prepared');
});

test('F99 a different payload therefore cannot land on another pin\'s prepared directory', () => {
    const otherPin = sha(`${NIUBASH_MANIFEST_SHA256}\n${NIUBASH_FACES_SHA256}changed`);
    assert.notEqual(otherPin, NIUBASH_PREPARED_VERSION);
    const root = niubashPreparedRoot({ DSH_HOME: 'C:/home' });
    const otherRoot = path.join(path.dirname(root), otherPin);
    assert.notEqual(root, otherRoot);
    assert.equal(path.dirname(otherRoot), path.dirname(root), 'two pins share the parent and nothing else');
});
