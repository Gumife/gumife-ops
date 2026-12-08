import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createResident } from '../../lib/execution/resident.js';

const endpoint = new URL('./fixtures/resident-endpoint.mjs', import.meta.url);

/** Minimal adapter from the host subprocess handle shape to a real child process. */
function nodeSpawn() {
    const child = spawn(process.execPath, [endpoint.pathname.replace(/^\/(\w:)/, '$1')], { stdio: ['pipe', 'pipe', 'pipe'] });
    const done = new Promise((resolve) => {
        child.on('exit', (exitCode, signal) => resolve({ exitCode, signal }));
    });
    return { stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, done, terminate: () => child.kill() };
}

/**
 * A frame whose deadline is the protocol's "no deadline" value must not be watched with a
 * timer. setTimeout stores its delay in a signed 32-bit int, so 2^31-1 plus a grace wrapped
 * and fired after one millisecond: inside the host every command without a configured timeout
 * came back TIMEOUT in about a second while the command had not even started (2026-12-08).
 */
test('a no-deadline frame is not killed by the client guard', async () => {
    const worker = createResident({ spawn: nodeSpawn, spec: {} });
    const result = await worker.request(JSON.stringify({ op: 'slow', ms: 150 }), { timeoutMs: 2_147_483_647, graceMs: 5000 });
    worker.close();
    assert.equal(result.interrupted, false, 'a no-deadline frame must run to completion');
    assert.equal(result.value.status, 'completed');
    assert.equal(worker.stats().timeouts, 0);
});

test('a zero budget means no client timer either', async () => {
    const worker = createResident({ spawn: nodeSpawn, spec: {} });
    const result = await worker.request(JSON.stringify({ op: 'slow', ms: 150 }), { timeoutMs: 0, graceMs: 20 });
    worker.close();
    assert.equal(result.interrupted, false);
    assert.equal(result.value.status, 'completed');
});

test('a real deadline still fires', async () => {
    const worker = createResident({ spawn: nodeSpawn, spec: {} });
    const result = await worker.request(JSON.stringify({ op: 'slow', ms: 4000 }), { timeoutMs: 60, graceMs: 40 });
    worker.close();
    assert.equal(result.interrupted, true);
    assert.equal(worker.stats().timeouts, 1);
});

test('the default budget is unchanged', async () => {
    const worker = createResident({ spawn: nodeSpawn, spec: {} });
    const result = await worker.request(JSON.stringify({ op: 'ping' }));
    worker.close();
    assert.equal(result.value.status, 'completed');
    assert.equal(worker.stats().timeouts, 0);
});
