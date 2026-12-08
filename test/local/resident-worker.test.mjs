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

function resident() {
    return createResident({ spawn: nodeSpawn, spec: {} });
}

test('one process answers sequential frames', async () => {
    const worker = resident();
    const first = await worker.request(JSON.stringify({ op: 'ping' }));
    const second = await worker.request(JSON.stringify({ op: 'ping' }));
    worker.close();
    assert.equal(first.value.status, 'completed');
    assert.equal(second.value.served, 2);
    assert.equal(worker.stats().spawns, 1, 'a resident worker must not respawn between frames');
    assert.equal(worker.stats().frames, 2);
});

test('a large frame survives the pipe', async () => {
    const worker = resident();
    const payload = 'x'.repeat(100_000);
    const result = await worker.request(JSON.stringify({ op: 'echo', payload }));
    worker.close();
    assert.equal(result.value.echo.length, 100_000);
});

test('a death mid-frame travels with the frame and the next frame respawns', async () => {
    const worker = resident();
    const dead = await worker.request(JSON.stringify({ op: 'die' }));
    assert.equal(dead.exitCode, 7);
    assert.equal(dead.value, undefined);
    const revived = await worker.request(JSON.stringify({ op: 'ping' }));
    worker.close();
    assert.equal(revived.value.served, 1);
    assert.equal(worker.stats().spawns, 2);
    assert.equal(worker.stats().deaths, 1);
});

test('a silent worker is reported as interrupted, never as completed', async () => {
    const worker = resident();
    const result = await worker.request(JSON.stringify({ op: 'slow', ms: 4000 }), { timeoutMs: 60, graceMs: 40 });
    assert.equal(result.interrupted, true);
    assert.equal(result.value, undefined);
    const next = await worker.request(JSON.stringify({ op: 'ping' }));
    worker.close();
    assert.equal(next.value.served, 1, 'the replacement process starts from a clean state');
    assert.equal(worker.stats().timeouts, 1);
    assert.equal(worker.stats().spawns, 2);
});

test('answers that are not JSON, or not objects, are invalid rather than fatal', async () => {
    const worker = resident();
    const result = await worker.request(JSON.stringify({ op: 'garbage' }));
    const after = await worker.request(JSON.stringify({ op: 'ping' }));
    worker.close();
    assert.equal(result.invalid, 'json');
    assert.equal(after.value.status, 'completed');
    assert.equal(worker.stats().spawns, 1, 'a bad answer must not retire the process');
});

test('concurrent requests are serialized on one process', async () => {
    const worker = resident();
    const results = await Promise.all([
        worker.request(JSON.stringify({ op: 'ping', payload: 'a' })),
        worker.request(JSON.stringify({ op: 'ping', payload: 'b' })),
        worker.request(JSON.stringify({ op: 'ping', payload: 'c' })),
    ]);
    worker.close();
    assert.deepEqual(results.map((entry) => entry.value.echo), ['a', 'b', 'c']);
    assert.deepEqual(results.map((entry) => entry.value.served), [1, 2, 3]);
    assert.equal(worker.stats().spawns, 1);
});

