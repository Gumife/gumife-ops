import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { requiredModeFor } from '../../lib/execution/jobs.js';
import { sessionTempDir } from '../../lib/session-temp.js';

// The model selects a root; the executor compares it against the roots the session already holds.
// That comparison used to call realpathSync.native on the selected root, so a root that did not
// exist threw into the worker's catch-all and was reported as EXECUTOR_UNAVAILABLE — an
// infrastructure fault, explicitly 'not a user authorization denial' (M6).

test('a not-yet-created path inside a linked workspace is still workspace-write', () => {
    // The leaf is missing, so the only thing that can resolve is its parent -- and the parent is
    // reached through a link. Falling back to the literal spelling left the leaf short while the
    // workspace resolved long, so the comparison called a path inside the workspace an outside one.
    const base = mkdtempSync(join(tmpdir(), 'dsh-ops-linked-ws-'));
    const real = join(base, 'real'), link = join(base, 'link');
    mkdirSync(real);
    try {
        symlinkSync(real, link, 'junction');
    }
    catch {
        return;
    }
    try {
        const absent = join(link, 'not-created-yet');
        assert.equal(requiredModeFor(absent, { workspaceRoot: link, additionalWritableRoots: [] }, sessionTempDir('session-l')), 'workspace-write', 'the leaf is missing but the workspace is the same directory');
    }
    finally {
        try { rmSync(link, { recursive: false, force: true }); } catch { /* junction removal */ }
        rmSync(base, { recursive: true, force: true });
    }
});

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
