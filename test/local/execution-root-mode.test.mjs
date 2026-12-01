import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { requiredModeFor } from '../../lib/execution/jobs.js';
import { sessionTempDir } from '../../lib/session-temp.js';

// The model selects a root; the executor compares it against the roots the session already holds.
// That comparison used to call realpathSync.native on the selected root, so a root that did not
// exist threw into the worker's catch-all and was reported as EXECUTOR_UNAVAILABLE — an
// infrastructure fault, explicitly 'not a user authorization denial' (M6).

const workspace = mkdtempSync(join(tmpdir(), 'dsh-ops-root-mode-'));
const policy = { workspaceRoot: workspace, additionalWritableRoots: [] };
const temp = sessionTempDir('session-1');

test('a root that does not exist is admitted or denied, never reported as broken infrastructure (M6)', () => {
    const missing = join(workspace, 'not-created-yet');
    assert.equal(requiredModeFor(missing, policy, temp), 'workspace-write', 'still inside the workspace lexically');
    assert.doesNotThrow(() => requiredModeFor(join(tmpdir(), 'dsh-ops-absent-root'), policy, temp));
});

test('a root outside the workspace and the session temp needs danger-full-access (M6)', () => {
    assert.equal(requiredModeFor(join(tmpdir(), 'dsh-ops-outside-root'), policy, temp), 'danger-full-access');
});

test('the workspace and the session temp are both held roots (M6)', () => {
    assert.equal(requiredModeFor(workspace, policy, temp), 'workspace-write');
    assert.equal(requiredModeFor(temp, policy, temp), 'workspace-write');
});

test('an explicit additional writable root counts as held when it exists (M6)', () => {
    const extra = mkdtempSync(join(tmpdir(), 'dsh-ops-extra-root-'));
    assert.equal(requiredModeFor(extra, { ...policy, additionalWritableRoots: [extra] }, temp), 'workspace-write');
});
