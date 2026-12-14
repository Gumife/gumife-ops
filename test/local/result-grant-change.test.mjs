/**
 * A cache grant that changed is a missing cache, not a failed call.
 *
 * The win32 branch compared the grant a caller passed in with the location it had remembered and
 * threw `Session cache grant changed` when they disagreed. That disagreement is normal: a restarted
 * host or a fresh write SID hands out a different cache root. Both call sites already swallowed the
 * throw, so the visible effect was a read that silently lost its cache.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resultStorage } from '../../lib/kernel/result-storage.js';
import { setCleanupRegistryDir } from '../../lib/kernel/result-cleanup-registry.js';

const windows = process.platform === 'win32';

const harness = () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'grant-change-'));
    const registry = path.join(tmp, 'registry');
    fs.mkdirSync(registry, { recursive: true });
    setCleanupRegistryDir(registry);
    const rootA = path.join(tmp, 'cache-a');
    const rootB = path.join(tmp, 'cache-b');
    const file = path.join(tmp, 'worker.py');
    let preps = 0;
    const sandbox = {
        async prepareResultStorage(argv) {
            preps += 1;
            fs.mkdirSync(rootA, { recursive: true });
            return { enforcement: 'partial', argv: ['python.exe', '--temp', rootA, '--temp-write-sid', 'S-1-4-1234-5678-1', '--', String(argv[0])] };
        },
    };
    const warnings = [];
    const ctx = {
        get(name) {
            if (name === 'tools')
                return { schemas: () => [{ name: 'ops_inspect_local_file' }], get: () => ({}) };
            if (name === 'sandbox')
                return sandbox;
            return undefined;
        },
        logger: { warn: (message) => { warnings.push(message); } },
    };
    const session = { id: 'sess-1' };
    const policy = { workspaceRoot: path.join(tmp, 'ws'), mode: 'workspace-write', sessionId: 'sess-1', additionalWritableRoots: [] };
    const grant = (root, sid) => ({ enforcement: 'partial', argv: ['python.exe', '--temp', root, '--temp-write-sid', sid, '--', file] });
    const call = (confined) => resultStorage(ctx, session, {}, file, 'inspect_local_file', policy, [], true, undefined, confined);
    return { rootA, rootB, grant, call, warnings, preps: () => preps };
};

test('a grant that names a different cache root yields no cache instead of throwing', { skip: !windows && 'win32 only' }, async () => {
    const h = harness();
    const first = await h.call();
    assert.equal(first?.root, h.rootA, 'the first call prepares and serves a root');

    const second = await h.call(h.grant(h.rootB, 'S-1-4-1234-9999-1'));
    assert.equal(second, undefined, 'a changed grant answers without a cache');
    assert.equal(h.warnings.length, 1, 'and says so once: ' + JSON.stringify(h.warnings));
});

test('the cache recovers on the next call instead of staying wedged', { skip: !windows && 'win32 only' }, async () => {
    const h = harness();
    await h.call();
    await h.call(h.grant(h.rootB, 'S-1-4-1234-9999-1'));
    const third = await h.call();
    assert.equal(third?.root, h.rootA, 'the forgotten location is prepared again');
    assert.equal(h.preps(), 2, 'the sandbox is asked again only after the cache was dropped');
});

test('a grant that agrees with the remembered location still serves the cache', { skip: !windows && 'win32 only' }, async () => {
    const h = harness();
    const first = await h.call();
    const again = await h.call(h.grant(h.rootA, 'S-1-4-1234-5678-1'));
    assert.equal(again?.root, first?.root);
    assert.equal(h.warnings.length, 0);
    assert.equal(h.preps(), 1, 'an agreeing grant does not re-prepare');
});
