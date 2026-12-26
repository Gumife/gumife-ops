// This module turns a Windows ACL prerequisite on before native execution. It refuses in several
// named ways and always promises; a missing root used to escape as a synchronous throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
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

test('a root below a directory that has an 8.3 short name is not a junction', async () => {
    // `PROGRA~1` is the short spelling of `Program Files`. A path below it resolves to a
    // different literal ancestor while nothing is redirected: the child's own name is
    // unchanged, so only the ancestor's spelling differs. Judging that difference at the
    // child level refused every root under such an ancestor, which is what a GitHub Actions
    // runner's `RUNNER~1` temporary directory is.
    const shortRoot = 'C:\\PROGRA~1\\Git';
    if (!existsSync(shortRoot))
        return;
    let calls = 0;
    await prepareWorkspace({ mode: 'workspace-write', workspaceRoot: shortRoot }, { platform: 'win32', run: async () => { calls += 1; } });
    assert.equal(calls, 1, 'the root was refused, so the preparation never ran');
});

test('a root reached through a junction is refused, and the script never runs', async () => {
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
        await assert.rejects(
            prepareWorkspace({ mode: 'workspace-write', workspaceRoot: link }, { platform: 'win32', run: async () => { calls += 1; } }),
            /junction or symlink/u,
        );
        assert.equal(calls, 0);
    }
    finally {
        try { rmSync(link, { recursive: false, force: true }); } catch { /* junction removal */ }
        rmSync(base, { recursive: true, force: true });
    }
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
