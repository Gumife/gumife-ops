import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { tryWslRead } from '../../lib/execution/wsl-worker.js';

const SOURCE = readFileSync(new URL('../../lib/execution/wsl-worker.js', import.meta.url), 'utf8');
const ROOT = '\\\\wsl.localhost\\Ubuntu\\home\\user';
const FILE = '\\\\wsl.localhost\\Ubuntu\\home\\user\\a.txt';

function packaged() {
    const root = mkdtempSync(path.join(os.tmpdir(), 'dsh-wsl-'));
    const dir = path.join(root, 'runtime', 'win32-x64');
    mkdirSync(dir, { recursive: true });
    const worker = path.join(dir, 'dsh-ops-worker.exe');
    writeFileSync(worker, 'pe');
    return { root, worker };
}

const envelope = (over = {}) => ({
    budget: { timeoutMs: 1000, maxBytes: 4096, ...(over.budget ?? {}) },
    request: {
        tool: 'read_files', root: ROOT, args: { path: FILE },
        ...(over.request ?? {}),
    },
});

const env = (over = {}) => ({ DSH_OPS_WSL_READS: '1', ...over });

async function call(box, over = {}) {
    return tryWslRead(
        undefined, over.file ?? box.worker, over.envelope ?? envelope(), 'C:\\work',
        over.signal ?? new AbortController().signal, () => true,
        over.config, {
            packageRoot: box.root,
            env: over.env ?? env(),
            platform: over.platform ?? 'win32',
        },
    );
}

test('a tool the WSL path never serves stays with the Windows backend and keeps its full budget', async () => {
    const box = packaged();
    const attempt = await call(box, { envelope: envelope({ request: { tool: 'bash' } }) });
    assert.equal(attempt.handled, false);
    assert.equal(attempt.remainingMs, 1000, 'no time was spent, so none was lost');
});

test('a non-Windows host never delegates', async () => {
    const box = packaged();
    const attempt = await call(box, { platform: 'darwin' });
    assert.equal(attempt.handled, false);
});

test('the opt-in flag still gates every read', async () => {
    const box = packaged();
    const attempt = await call(box, { env: env({ DSH_OPS_WSL_READS: '0' }) });
    assert.equal(attempt.handled, false);
});

test('a Windows cursor is never replayed on another backend', async () => {
    const box = packaged();
    const attempt = await call(box, { envelope: envelope({ request: { args: { path: FILE, continuation: 'win-12' } } }) });
    assert.equal(attempt.handled, false);
});

test('a request without a WSL root falls back, and a pinned continuation reports SEARCH_STALE', async () => {
    const box = packaged();
    const loose = await call(box, { envelope: envelope({ request: { root: undefined } }) });
    assert.equal(loose.handled, false);
    const pinned = await call(box, { envelope: envelope({ request: { root: undefined, args: { path: FILE, continuation: 'w1:abc' } } }) });
    assert.equal(pinned.handled, true);
    assert.equal(pinned.value.error.code, 'SEARCH_STALE');
});

test('a caller-pinned worker binary wins over the packaged one', async () => {
    const box = packaged();
    const byConfig = await call(box, { config: { binaryPath: 'D:\\other\\worker.exe' } });
    assert.equal(byConfig.handled, false);
    const byEnv = await call(box, { env: env({ DSH_OPS_WORKER_BIN: 'D:\\other\\worker.exe' }) });
    assert.equal(byEnv.handled, false);
});

test('an executable that is not the packaged Windows worker never delegates', async () => {
    const box = packaged();
    const attempt = await call(box, { file: path.join(box.root, 'other.exe') });
    assert.equal(attempt.handled, false);
    assert.equal(attempt.remainingMs, 1000);
});

test('a failed verification hands the Windows backend only what is left of the budget', async () => {
    const box = packaged();
    // A payload big enough that hashing it outlasts the whole budget, and a receipt that cannot
    // match it: verification reads the file, hashes it, then rejects. That spend is real.
    const linux = path.join(box.root, 'runtime', 'linux-x64');
    mkdirSync(linux, { recursive: true });
    writeFileSync(path.join(linux, 'dsh-ops-worker'), Buffer.alloc(4 * 1024 * 1024, 0x41));
    writeFileSync(path.join(linux, 'provenance.json'), JSON.stringify({
        version: '9.9.9', target: 'linux-x64', executable: 'dsh-ops-worker', sha256: 'b'.repeat(64),
    }));
    writeFileSync(path.join(box.root, 'package.json'), JSON.stringify({ version: '9.9.9' }));
    const attempt = await call(box, { envelope: envelope({ budget: { timeoutMs: 1 } }) });
    assert.equal(attempt.handled, false);
    assert.equal(attempt.remainingMs, 0, 'verification spent the budget; the fallback must not get a fresh one');
});

test('a pinned continuation whose payload cannot be verified is unavailable, never silently downgraded', async () => {
    const box = packaged();
    const attempt = await call(box, { envelope: envelope({ request: { args: { path: FILE, continuation: 'w1:abc' } } }) });
    assert.equal(attempt.handled, true);
    assert.equal(attempt.value.status, 'error');
    assert.equal(attempt.value.error.code, 'EXECUTOR_UNAVAILABLE');
});

test('the verification failure path is written to carry the remaining budget, not a default', () => {
    const verifyAt = SOURCE.indexOf('digest = verifyPackagedWorker');
    assert.ok(verifyAt > 0, 'the verification call is present');
    const deadlineAt = SOURCE.indexOf('const deadline = performance.now()');
    assert.ok(deadlineAt > 0 && deadlineAt < verifyAt, 'the deadline is set before verification can spend time');
    const catchAt = SOURCE.indexOf('catch (error) {', verifyAt);
    assert.ok(catchAt > verifyAt, 'the verification failure is caught right there');
    const tail = SOURCE.slice(catchAt, catchAt + 600);
    assert.ok(tail.includes('return fallback(remaining());'), 'the fallback receives the remaining budget');
    assert.ok(tail.includes('warn('), 'and the refusal is logged instead of silent');
});
