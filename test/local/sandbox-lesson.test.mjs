import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { sandboxModeNote } from '../../lib/ptc/batching-guidance.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(here, '..', '..', rel), 'utf8');

test('each live mode names the request it actually needs', () => {
    assert.match(sandboxModeNote('read-only'), /^Sandbox mode: read-only\./u);
    assert.match(sandboxModeNote('read-only'), /sandbox_permissions: "workspace-write"/u);
    assert.match(sandboxModeNote('workspace-write'), /^Sandbox mode: workspace-write\./u);
    assert.match(sandboxModeNote('workspace-write'), /danger-full-access/u);
    assert.match(sandboxModeNote('danger-full-access'), /Never send sandbox_permissions/u);
});

test('an unknown or absent policy adds nothing', () => {
    assert.equal(sandboxModeNote(undefined), '');
    assert.equal(sandboxModeNote('unknown-mode'), '');
});

test('the note never invites an escalation the session already has', () => {
    assert.doesNotMatch(sandboxModeNote('danger-full-access'), /send sandbox_permissions: /u);
    assert.match(sandboxModeNote('workspace-write'), /only to leave it/u);
});

test('both delivery paths append the live mode and share one revision', () => {
    const source = read('lib/publication/ptc.js');
    assert.equal((source.match(/sandboxNote\(agent\)/gu) ?? []).length, 2, 'first teach and re-teach');
    assert.match(source, /const sandboxNote = \(agent\) =>/u);
    assert.match(read('lib/ptc/batching-guidance.js'), /BATCHING_GUIDANCE_REVISION = '10'/u);
});
