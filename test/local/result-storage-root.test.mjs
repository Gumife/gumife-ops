/**
 * A result-cache root the filesystem no longer has is not a cache.
 *
 * The POSIX branch always re-derived a location when the root had been removed externally; the
 * win32 branch only prepared storage when it had no location at all, so a remembered, deleted
 * root went straight to the worker — which opens the root by handle and fails every call
 * afterwards (native/crates/ops-results/src/cache.rs open_dir_nofollow).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resultStorage } from '../../lib/kernel/result-storage.js';
import { setCleanupRegistryDir } from '../../lib/kernel/result-cleanup-registry.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const source = fs.readFileSync(path.join(ROOT, 'lib', 'kernel', 'result-storage.js'), 'utf8');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'result-storage-'));
const registry = path.join(tmp, 'registry');
fs.mkdirSync(registry, { recursive: true });
setCleanupRegistryDir(registry);

const cacheRoot = path.join(tmp, 'cache-root');
const file = path.join(tmp, 'worker.py');
const session = { id: 'sess-1' };
const policy = { workspaceRoot: path.join(tmp, 'ws'), mode: 'workspace-write', sessionId: 'sess-1', additionalWritableRoots: [] };

let preps = 0;
let recreate = true;
const sandbox = {
    async prepareResultStorage(argv) {
        preps += 1;
        if (recreate) fs.mkdirSync(cacheRoot, { recursive: true });
        return { enforcement: 'partial', argv: ['python.exe', '--temp', cacheRoot, '--temp-write-sid', 'S-1-4-1234-5678-1', '--', String(argv[0])] };
    },
};
const ctx = {
    get(name) {
        if (name === 'tools') return { schemas: () => [{ name: 'ops_inspect_local_file' }], get: () => ({}) };
        if (name === 'sandbox') return sandbox;
        return undefined;
    },
};
const call = (overrides = {}) => resultStorage(ctx, session, {}, file, 'inspect_local_file', { ...policy, ...overrides }, [], true);

try {
    if (process.platform === 'win32') {
        const first = await call();
        ok('1 the first call prepares a root', preps === 1, String(preps));
        ok('2 that root is handed out and exists', Boolean(first?.root) && fs.existsSync(first.root), String(first?.root));
        ok('3 the root is registered for deferred cleanup', fs.readdirSync(registry).length === 1, String(fs.readdirSync(registry).length));

        fs.rmSync(cacheRoot, { recursive: true, force: true });
        const second = await call();
        ok('4 a deleted root is not handed back', second === undefined || fs.existsSync(second.root), String(second?.root));
        ok('5 the sandbox is asked to prepare storage again', preps === 2, String(preps));
        ok('6 the replacement root is usable', second === undefined || Boolean(second.root), String(second?.root));

        fs.rmSync(cacheRoot, { recursive: true, force: true });
        recreate = false;
        let threw = '';
        let third;
        try { third = await call(); } catch (error) { threw = String(error && error.message); }
        ok('7 a reusable grant naming a missing root yields no cache', threw === '' && third === undefined, threw || String(third?.root));
        ok('8 that path did ask the sandbox again', preps === 3, String(preps));

        const before = preps;
        const readonly = await call({ mode: 'read-only' });
        ok('9 a read-only call after the loss simply loses the cache', readonly === undefined, String(readonly?.root));
        ok('10 a read-only call does not prepare storage', preps === before, String(preps));

        /* A grant that names a root which does not exist must not become a cache EVEN when the
         * sandbox reports full enforcement: the win32 branch has to re-check the root it just
         * derived, not only the one it remembered. Asserted by driving the call, not by matching
         * the branch's brace layout — the two assertions here used to be source-shape regexes and
         * went red on a refactor that changed no behaviour at all. */
        recreate = true;
        const missingGrant = path.join(tmp, 'granted-missing');
        const deriveMissing = async (argv) => {
            preps += 1;
            return { enforcement: 'full', argv: ['python.exe', '--temp', missingGrant, '--temp-write-sid', 'S-1-4-1234-5678-1', '--', String(argv[0])] };
        };
        const originalPrepare = sandbox.prepareResultStorage;
        sandbox.prepareResultStorage = deriveMissing;
        const preparesBefore = preps;
        const missing = await call();
        sandbox.prepareResultStorage = originalPrepare;
        ok('11 a full grant naming a missing root yields no cache', missing === undefined, String(missing?.root));
        ok('12 that path did derive a root and re-check it', preps === preparesBefore + 1, String(preps));

        /* One structural anchor, kept narrow on purpose: after deriving a root from a grant, the
         * branch must validate THAT root before handing it out. Anchored to the derivation so the
         * remembered-root guard elsewhere in the function cannot satisfy it. */
        ok('13 the win32 branch validates the root it just derived',
            /location = windowsCacheLocation\(confined\.argv\);[\s\S]{0,300}?!fs\.existsSync\(location\.root\)/u.test(source));
    }
    else {
        const first = await call();
        ok('1 a POSIX root is created', Boolean(first?.root) && fs.existsSync(first.root), String(first?.root));
        fs.rmSync(first.root, { recursive: true, force: true });
        const second = await call();
        ok('2 a deleted POSIX root is recreated, never reused', Boolean(second?.root) && fs.existsSync(second.root), String(second?.root));
        ok('3 a read-only call after the loss simply loses the cache', (await call({ mode: 'read-only' })) === undefined || fs.existsSync(cacheRoot));
    }
}
finally {
    recreate = true;
    setCleanupRegistryDir(undefined);
    fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }
