import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { errorDetail } from '../../lib/execution/boundary.js';
import * as files from '../../lib/execution/files.js';
import * as jobs from '../../lib/execution/jobs.js';
import { tryWslRead } from '../../lib/execution/wsl-worker.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// The usage ledger lives under DSH_HOME and is written by the tool path itself, after a call
// fails. Without this, two probe calls landed in the operator's real usage.jsonl on every run.
process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-executor-detail-'));
let passed = 0;
const failures = [];
function check(name, run) {
    try {
        run();
        passed += 1;
    }
    catch (error) {
        failures.push(`${name}: ${error.message}`);
    }
}
async function checkAsync(name, run) {
    try {
        await run();
        passed += 1;
    }
    catch (error) {
        failures.push(`${name}: ${error.message}`);
    }
}

// ---- errorDetail: the cause survives as one bounded line ----
check('errorDetail keeps an Error message', () => {
    assert.equal(errorDetail(new Error('AUTHORITY_CONFIGURATION_REJECTED: root does not exist')),
        'AUTHORITY_CONFIGURATION_REJECTED: root does not exist');
});
check('errorDetail keeps a plain string', () => {
    assert.equal(errorDetail('plain failure'), 'plain failure');
});
check('errorDetail keeps a thrown non-error value', () => {
    assert.equal(errorDetail(42), '42');
});
check('errorDetail collapses newlines and Windows wrapping', () => {
    assert.equal(errorDetail(new Error('line one\r\n\tat inner\n\nline two')), 'line one at inner line two');
});
check('errorDetail trims surrounding whitespace', () => {
    assert.equal(errorDetail(new Error('   spaced   ')), 'spaced');
});
check('errorDetail bounds a long message and marks the cut', () => {
    const long = errorDetail(new Error('x'.repeat(900)));
    assert.equal(long.length, 401);
    assert.ok(long.endsWith('\u2026'));
});
check('errorDetail honours an explicit limit', () => {
    assert.equal(errorDetail('abcdef', 3), 'abc\u2026');
});

// ---- files.invoke: an unexpected throw is refused, but the cause is reported ----
function fakeCtx({ warn = () => { }, policyResolve } = {}) {
    return {
        get(name) {
            if (name === 'sandboxPolicy' && policyResolve) return { resolve: policyResolve };
            return undefined;
        },
        logger: { warn },
        emit() { },
        effect(fn) { return fn?.(); },
    };
}
const exec = { agent: { session: { id: 'session-probe' } } };
const signal = new AbortController().signal;

await checkAsync('files.invoke names the thrown cause', async () => {
    const warns = [];
    const out = await files.invoke(fakeCtx({ warn: message => warns.push(message) }), path.join(ROOT, 'lib', 'index.js'), 'read', { path: 'lib/index.js' }, exec, signal, {});
    assert.equal(out?.error?.code, 'EXECUTOR_UNAVAILABLE');
    assert.match(out.error.message, /no unrestricted fallback was attempted/);
    assert.match(out.error.message, /Cause: .+/);
    assert.equal(warns.length, 1);
    assert.match(warns[0], /^dsh-ops: read failed before the worker ran: .+/);
});
await checkAsync('files.invoke keeps the refusal when a logger is absent', async () => {
    const ctx = fakeCtx();
    delete ctx.logger;
    const out = await files.invoke(ctx, path.join(ROOT, 'lib', 'index.js'), 'glob', { pattern: '*' }, exec, signal, {});
    assert.equal(out?.error?.code, 'EXECUTOR_UNAVAILABLE');
});

// ---- jobs.invoke: same rule on the session/admission layer ----
await checkAsync('jobs.invoke names the thrown cause', async () => {
    const warns = [];
    let calls = 0;
    const admission = () => {
        calls += 1;
        if (calls === 1)
            throw new Error('ADMISSION_BOOM: admission service missing');
        return true;
    };
    const out = await jobs.invoke(fakeCtx({ warn: message => warns.push(message) }), path.join(ROOT, 'lib', 'index.js'), 'bash', { command: 'echo hi' }, exec, signal, {}, admission);
    assert.equal(out?.error?.code, 'EXECUTOR_UNAVAILABLE');
    assert.match(out.error.message, /Cause: ADMISSION_BOOM: admission service missing/);
    assert.equal(warns.length, 1);
    assert.match(warns[0], /^dsh-ops: bash failed before the worker ran: ADMISSION_BOOM/);
});

// ---- wsl-worker: a refused Linux payload leaves a log line ----
function envelope(root) {
    return { request: { tool: 'glob', args: { path: root }, root, deny_roots: [], write_roots: [] }, budget: { timeoutMs: 5000 } };
}
// The checked-in linux payload verifies, so a refusal has to be forced: an empty package root has
// no linux payload at all, which is exactly what a trimmed install looks like.
const emptyRoot = fs.mkdtempSync(path.join(process.env.TEMP ?? os.tmpdir(), 'dsh-ops-wsl-probe-'));
const packagedFile = (root) => path.join(root, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
const wslRoot = '\\\\wsl$\\Ubuntu\\home';

await checkAsync('wsl fallback logs why the Linux payload was refused', async () => {
    const warns = [];
    const out = await tryWslRead(undefined, packagedFile(emptyRoot), envelope(wslRoot), wslRoot, signal, () => true, {},
        { packageRoot: emptyRoot, env: { DSH_OPS_WSL_READS: '1' }, platform: 'win32', warn: message => warns.push(message) });
    assert.equal(out?.handled, false);
    assert.equal(warns.length, 1);
    assert.match(warns[0], /WSL reads fell back to the Windows worker: the Linux payload failed verification/);
    assert.match(warns[0], /ENOENT|no such file|receipt|provenance/i);
});
await checkAsync('wsl fallback stays quiet without a logger', async () => {
    const out = await tryWslRead(undefined, packagedFile(emptyRoot), envelope(wslRoot), wslRoot, signal, () => true, {},
        { packageRoot: emptyRoot, env: { DSH_OPS_WSL_READS: '1' }, platform: 'win32' });
    assert.equal(out?.handled, false);
});
await checkAsync('a pinned continuation still reports the backend as unavailable', async () => {
    const warns = [];
    const request = { tool: 'glob', args: { path: wslRoot, continuation: 'w1:0123456789abcdef0123456789abcdef:s1:x' }, root: wslRoot, deny_roots: [], write_roots: [] };
    const out = await tryWslRead(undefined, packagedFile(emptyRoot), { request, budget: { timeoutMs: 5000 } }, wslRoot, signal, () => true, {},
        { packageRoot: emptyRoot, env: { DSH_OPS_WSL_READS: '1' }, platform: 'win32', warn: message => warns.push(message) });
    assert.equal(out?.handled, true);
    assert.equal(out.value.error.code, 'EXECUTOR_UNAVAILABLE');
    assert.match(out.value.error.message, /continuation is unavailable/);
    assert.equal(warns.length, 1);
});
await checkAsync('a package without the linux payload refuses a WSL read and says why', async () => {
    const warns = [];
    const out = await tryWslRead(undefined, packagedFile(ROOT), envelope(wslRoot), wslRoot, signal, () => true, {},
        { packageRoot: ROOT, env: { DSH_OPS_WSL_READS: '1' }, platform: 'win32', warn: message => warns.push(message) });
    // This package ships win32-x64 only, so a WSL read has no payload behind it. It must
    // refuse with a reason rather than answer from a payload that is not there, and it must
    // say so once instead of failing quietly.
    assert.equal(warns.length, 1, 'the absent linux payload is reported once');
    assert.notEqual(out?.handled, true, 'must not claim to have served a read it has no payload for');
});
fs.rmSync(emptyRoot, { recursive: true, force: true });

// ---- static gates: neither catch block may fall back to a bare refusal again ----
function source(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
check('both outer catches attach the cause', () => {
    for (const [rel, text] of [['lib/execution/files.js', 'DSH file authority or preparation is unavailable'], ['lib/execution/jobs.js', 'DSH authority or execution services are unavailable']]) {
        const body = source(rel);
        assert.ok(body.includes('errorDetail(error)'), `${rel} does not build an errorDetail`);
        assert.ok(body.includes(`was attempted. Cause: ${'${detail}'}`), `${rel} keeps a bare refusal`);
        assert.ok(body.includes('failed before the worker ran'), `${rel} does not log the cause`);
    }
});
check('the worker path forwards a warn sink to the WSL delegate', () => {
    assert.ok(source('lib/execution/files.js').includes('warn: message => ctx.logger?.warn?.(message)'));
    const worker = source('lib/execution/wsl-worker.js');
    assert.ok(worker.includes('const warn = options.warn ?? (() => { });'));
    assert.ok(worker.includes('WSL reads fell back to the Windows worker'));
});
check('errorDetail is exported from the boundary module', () => {
    assert.ok(source('lib/execution/boundary.js').includes('export function errorDetail'));
});

if (failures.length) {
    for (const failure of failures)
        console.error(`FAIL ${failure}`);
    console.error(`${passed} passed, ${failures.length} failed`);
    process.exit(1);
}
console.log(`${passed} passed, 0 failed`);