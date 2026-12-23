// This module turns a Windows ACL prerequisite on before native execution. It refuses in several
// named ways and always promises; a missing root used to escape as a synchronous throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareWorkspace } from '../../lib/workspace-preparation.js';

test('a platform or mode that needs no preparation resolves without running the script', async () => {
    let calls = 0;
    const run = async () => { calls += 1; };
    await prepareWorkspace({ mode: 'workspace-write', workspaceRoot: 'E:/x' }, { platform: 'linux', run });
    await prepareWorkspace({ mode: 'danger-full-access', workspaceRoot: 'E:/x' }, { platform: 'win32', run });
    assert.equal(calls, 0);
});

test('a relative root is rejected, and nothing is prepared', async () => {
    let calls = 0;
    await assert.rejects(
        prepareWorkspace({ mode: 'workspace-write', workspaceRoot: 'relative/dir' }, { platform: 'win32', run: async () => { calls += 1; } }),
        /Invalid authoritative workspace root/u,
    );
    assert.equal(calls, 0);
});

test('a missing root rejects instead of throwing before the promise exists', async () => {
    let calls = 0;
    const missing = join(tmpdir(), 'ops-prep-missing-' + String(Date.now()));
    let returned;
    assert.doesNotThrow(() => {
        returned = prepareWorkspace({ mode: 'workspace-write', workspaceRoot: missing }, { platform: 'win32', run: async () => { calls += 1; } });
    }, 'the refusal escaped as a synchronous throw');
    await assert.rejects(returned, /cannot be resolved \(ENOENT\)/u);
    assert.equal(calls, 0);
});

test('a root reached through a junction is handed to the script, which owns that judgement', async () => {
    // The JS side no longer asks this question. fs.lstatSync().isSymbolicLink() is false for a
    // directory junction, so a JS answer here was silently wrong (a junction root sailed through
    // the old check). bin/prepare-workspace.ps1 reads the ReparsePoint attribute up the ancestry
    // before it opens an ACL, so it is the single authority; this test pins that delegation.
    const base = mkdtempSync(join(tmpdir(), 'ops-prep-link-'));
    const target = join(base, 'real');
    const link = join(base, 'linked');
    mkdirSync(target);
    let linked = true;
    try {
        symlinkSync(target, link, 'junction');
    }
    catch {
        linked = false;
    }
    try {
        if (!linked) return;
        let calls = 0;
        await prepareWorkspace({ mode: 'workspace-write', workspaceRoot: link }, { platform: 'win32', run: async () => { calls += 1; } });
        assert.equal(calls, 1, 'the preparation script, not this module, must judge a linked root');
    }
    finally {
        try { rmSync(link, { recursive: false, force: true }); } catch { /* junction removal */ }
        rmSync(base, { recursive: true, force: true });
    }
});

test('the script token and the classifier token stay the same string', () => {
    // Renaming the script's refusal without renaming the classifier silently falls back to
    // PREREQUISITE's WRITE_OWNER advice, which is the exact misdiagnosis this module once shipped.
    const ps1 = readFileSync(new URL('../../bin/prepare-workspace.ps1', import.meta.url), 'utf8');
    const js = readFileSync(new URL('../../lib/workspace-preparation.js', import.meta.url), 'utf8');
    const token = ps1.match(/throw '(DSH_OPS_[A-Z_]+):/u);
    assert.ok(token, 'the preparation script must throw a machine-readable token');
    assert.match(js, new RegExp(token[1], 'u'), 'the classifier must match that same token');
});

test('two concurrent preparations of one root run the script once', async () => {
    const base = mkdtempSync(join(tmpdir(), 'ops-prep-once-'));
    try {
        let calls = 0;
        const run = async () => { calls += 1; await new Promise((resolve) => setTimeout(resolve, 5)); };
        await Promise.all([
            prepareWorkspace({ mode: 'workspace-write', workspaceRoot: base }, { platform: 'win32', run }),
            prepareWorkspace({ mode: 'workspace-write', workspaceRoot: base }, { platform: 'win32', run }),
        ]);
        assert.equal(calls, 1);
    }
    finally {
        rmSync(base, { recursive: true, force: true });
    }
});
