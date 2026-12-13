import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resultStorage } from '../../lib/kernel/result-storage.js';
import { CAPABILITIES } from '../../lib/capabilities/registry.js';
import { setCleanupRegistryDir } from '../../lib/kernel/result-cleanup-registry.js';

// 0.3.0 dropped the registry's schemas() view. currentTools() used to call it unguarded, the
// TypeError escaped into files.js's .catch(() => undefined), and every read silently lost its
// storage grant — no reference, only a spill file.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'result-storage-registry-'));
const registry = path.join(tmp, 'registry');
fs.mkdirSync(registry, { recursive: true });
setCleanupRegistryDir(registry);

const cacheRoot = path.join(tmp, 'cache-root');
const file = path.join(tmp, 'worker.py');
const session = { id: 'sess-1' };
const policy = { workspaceRoot: path.join(tmp, 'ws'), mode: 'workspace-write', sessionId: 'sess-1', additionalWritableRoots: [] };
const sandbox = {
    // The cache-only entry point, not confine(): the legacy confine branch calls
    // prepareWorkspace(), which spawns a child that a confined test runner cannot start.
    async prepareResultStorage(argv) {
        fs.mkdirSync(cacheRoot, { recursive: true });
        return { enforcement: 'partial', argv: ['python.exe', '--temp', cacheRoot, '--temp-write-sid', 'S-1-4-1234-5678-1', '--', String(argv[0])] };
    },
};
const ctxFrom = (tools) => ({ get: (name) => name === 'tools' ? tools : name === 'sandbox' ? sandbox : undefined });
fs.mkdirSync(policy.workspaceRoot, { recursive: true });
const call = (ctx) => resultStorage(ctx, session, {}, file, 'inspect_local_file', policy, [], true);

test('a registry without schemas still yields storage, and claims every capability as a holder', async () => {
    if (process.platform !== 'win32')
        return;
    const storage = await call(ctxFrom({ get: () => ({}) }));
    assert.ok(storage?.root, 'the grant is not lost to a missing enumeration view');
    const allowed = storage.allowedTools ?? [];
    assert.ok(allowed.includes('inspect_local_file'), 'the calling tool is always a holder');
    assert.equal(allowed.length, CAPABILITIES.length, 'an unanswerable registry widens, never narrows: ' + allowed.join(','));
});

test('a registry that can enumerate keeps the allowed set to what it projects', async () => {
    if (process.platform !== 'win32')
        return;
    const storage = await call(ctxFrom({ schemas: () => [{ name: 'ops_glob' }], get: () => ({}) }));
    const allowed = storage?.allowedTools ?? [];
    assert.ok(allowed.includes('inspect_local_file'), 'the calling tool stays a holder');
    assert.ok(allowed.includes('glob'), 'a projected capability stays a holder');
    assert.ok(!allowed.includes('grep'), 'an unprojected capability does not: ' + allowed.join(','));
});
