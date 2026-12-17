import './_isolate-state.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { callWorker, closeResidents, residentStats } from '../../lib/execution/resident-client.js';
import { healthSnapshot, resetHealth } from '../../lib/execution/resident-health.js';

/**
 * A fake host subprocess service with the three shapes this client can ask for:
 * the capability probe, a resident serve handle, and the one-shot batch exchange.
 */
function fakeSubprocess(options = {}) {
    const seen = { probe: 0, serve: 0, oneShot: 0 };
    const outputs = [];
    const service = {
        seen,
        spawn(spec) {
            const tag = spec.argv[1];
            if (tag === '--capabilities') {
                seen.probe += 1;
                const text = options.capabilities === false ? 'not json' : JSON.stringify({ protocol: 1, serve: options.serve !== false, version: 'test' });
                return {
                    done: Promise.resolve({ exitCode: 0, signal: null }),
                    collected: { stdout: { readFrom: () => ({ text, lossy: false }) }, stderr: { readFrom: () => ({ text: '', lossy: false }) } },
                };
            }
            if (tag === '--serve') {
                seen.serve += 1;
                const input = new PassThrough();
                const output = new PassThrough();
                input.on('data', (chunk) => {
                    for (const line of chunk.toString('utf8').split('\n')) {
                        if (line.trim() === '') continue;
                        outputs.push(line);
                        let frame;
                        try {
                            frame = JSON.parse(line);
                        }
                        catch {
                            frame = line;
                        }
                        if (options.delayMs > 0) {
                            setTimeout(() => output.write(JSON.stringify({ status: 'completed', frame }) + '\n'), options.delayMs);
                        }
                        else {
                            setImmediate(() => output.write(JSON.stringify({ status: 'completed', frame }) + '\n'));
                        }
                    }
                });
                return {
                    stdin: input,
                    stdout: output,
                    stderr: new PassThrough(),
                    done: new Promise(() => {}),
                    terminate: () => { input.destroy(); output.destroy(); },
                };
            }
            seen.oneShot += 1;
            return {
                done: Promise.resolve({ exitCode: 0, signal: null }),
                collected: { stdout: { readFrom: () => ({ text: '{"status":"completed","via":"one-shot"}', lossy: false }) }, stderr: { readFrom: () => ({ text: '', lossy: false }) } },
            };
        },
    };
    return service;
}

function oneShotSpec() {
    return { argv: ['fake-worker'], cwd: '.', stdio: { stdin: { data: 'frame' }, stdout: { maxBytes: 4096 } }, graceMs: 1000 };
}


/**
 * The host hands over a class instance whose spawn touches private state, so a detached
 * call throws. This client must call it as a method; doing so through a bare reference
 * made the probe fail silently and sent every call down the one-shot path.
 */
function methodBoundSubprocess() {
    const inner = fakeSubprocess();
    class Service {
        #live = new Set();
        spawn(spec) {
            this.#live.add(spec);
            return inner.spawn(spec);
        }
    }
    const service = new Service();
    return { service, seen: inner.seen };
}

test('a probe that cannot run leaves a trace line', async () => {
    closeResidents();
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { readFileSync, mkdtempSync } = await import('node:fs');
    const file = join(mkdtempSync(join(tmpdir(), 'probe-trace-')), 'trace.jsonl');
    const saved = { ...process.env };
    process.env.DSH_OPS_SPAWN_TRACE = '1';
    process.env.DSH_OPS_SPAWN_TRACE_FILE = file;
    try {
        const inner = fakeSubprocess({ capabilities: false });
        const service = { spawn: (spec) => { if (spec.argv[1] === '--capabilities') throw new TypeError('service detached'); return inner.spawn(spec); } };
        const result = await callWorker({ subprocess: service, binary: 'fake-p', cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {} });
        closeResidents();
        assert.equal(result.value.via, 'one-shot', String(inner.seen.probe));
        const lines = readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
        assert.equal(lines[0].probe, 'spawn-error');
                         assert.match(lines[0].message, /service detached/);
    }
    finally {
        process.env = saved;
    }
});

test('the host service is used as a method, not a detached function', async () => {
    closeResidents();
    const { service, seen } = methodBoundSubprocess();
    const options = { subprocess: service, binary: 'fake-m', cwd: '.', spec: oneShotSpec(), input: JSON.stringify({ tool: 'stat' }), timeoutMs: 5000, graceMs: 100, config: {} };
    const result = await callWorker(options);
    closeResidents();
    assert.equal(result.value.status, 'completed');
    assert.equal(seen.probe, 1, 'the probe must reach the service');
    assert.equal(seen.serve, 1, 'a capable binary must be used resident');
    assert.equal(seen.oneShot, 0);
});

test('a serve-capable binary is used once for many calls', async () => {
    closeResidents();
    const subprocess = fakeSubprocess();
    const options = { subprocess, binary: 'fake-a', cwd: '.', spec: oneShotSpec(), input: JSON.stringify({ tool: 'stat' }), timeoutMs: 5000, graceMs: 100, config: {} };
    const first = await callWorker(options);
    const second = await callWorker({ ...options, input: JSON.stringify({ tool: 'read_files' }) });
    closeResidents();
    assert.equal(first.value.status, 'completed');
    assert.equal(second.value.status, 'completed');
    assert.equal(subprocess.seen.probe, 1);
    assert.equal(subprocess.seen.serve, 1);
    assert.equal(subprocess.seen.oneShot, 0);
});

test('a binary without the capability falls back to one-shot every time', async () => {
    closeResidents();
    const subprocess = fakeSubprocess({ serve: false });
    const options = { subprocess, binary: 'fake-b', cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {} };
    const first = await callWorker(options);
    const second = await callWorker(options);
    closeResidents();
    assert.equal(first.value.via, 'one-shot');
    assert.equal(second.value.via, 'one-shot');
    assert.equal(subprocess.seen.probe, 1, 'the probe result is cached');
    assert.equal(subprocess.seen.oneShot, 2);
    assert.equal(subprocess.seen.serve, 0);
});

test('an unparseable capability answer never enables the resident path', async () => {
    closeResidents();
    const subprocess = fakeSubprocess({ capabilities: false });
    const result = await callWorker({ subprocess, binary: 'fake-c', cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {} });
    closeResidents();
    assert.equal(result.value.via, 'one-shot');
    assert.equal(subprocess.seen.serve, 0);
});

test('residentWorker off skips the probe and stays on one-shot', async () => {
    closeResidents();
    const subprocess = fakeSubprocess();
    const result = await callWorker({ subprocess, binary: 'fake-d', cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: { residentWorker: 'off' } });
    closeResidents();
    assert.equal(result.value.via, 'one-shot');
    assert.equal(subprocess.seen.probe, 0);
    assert.equal(subprocess.seen.serve, 0);
});

test('a spawn that throws during the probe falls back instead of failing the call', async () => {
    closeResidents();
    const service = {
        spawn(spec) {
            if (spec.argv[1] === '--capabilities') throw new Error('spawn refused');
            return {
                done: Promise.resolve({ exitCode: 0, signal: null }),
                collected: { stdout: { readFrom: () => ({ text: '{"status":"completed","via":"one-shot"}', lossy: false }) }, stderr: { readFrom: () => ({ text: '', lossy: false }) } },
            };
        },
    };
    const result = await callWorker({ subprocess: service, binary: 'fake-e', cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {} });
    closeResidents();
    assert.equal(result.value.via, 'one-shot');
});

test('enabled false keeps a confined call on the one-shot path', async () => {
    closeResidents();
    const subprocess = fakeSubprocess();
    const result = await callWorker({ subprocess, binary: 'fake-g', cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {}, enabled: false });
    closeResidents();
    assert.equal(result.value.via, 'one-shot');
    assert.equal(subprocess.seen.probe, 0, 'a confined call pays no probe');
    assert.equal(subprocess.seen.serve, 0);
});

test('closeResidents terminates the pool and counters restart from zero', async () => {
    closeResidents();
    const subprocess = fakeSubprocess();
    const options = { subprocess, binary: 'fake-f', cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {} };
    await callWorker(options);
    const before = residentStats();
    closeResidents();
    const after = residentStats();
    assert.equal(before.frames, 1);
    assert.equal(before.spawns, 1);
    assert.equal(after.workers, 0);
});

test('a call that finds every instance busy takes the one-shot path and says why', async () => {
    closeResidents();
    const inner = fakeSubprocess();
    const service = {
        spawn(spec) {
            const handle = inner.spawn(spec);
            // Hold every resident frame so both instances are still mid-frame when the third
            // call arrives, which is exactly the burst a background job used to block.
            if (spec.argv[1] === '--serve')
                handle.stdin.write = () => true;
            return handle;
        },
    };
    const options = (input) => ({ subprocess: service, binary: 'fake-busy', cwd: '.', spec: oneShotSpec(), input, timeoutMs: 200, graceMs: 60, config: {}, channel: 'file' });
    const held = [callWorker(options('{"tool":"stat"}')), callWorker(options('{"tool":"glob"}'))];
    await new Promise((resolve) => setTimeout(resolve, 100));
    const third = await callWorker(options('{"tool":"read_files"}'));
    const first = await Promise.all(held);
    closeResidents();
    assert.equal(third.value.via, 'one-shot', 'the cap sends the call down the host path');
    assert.equal(inner.seen.serve, 2, 'the file channel caps at two instances');
    assert.equal(inner.seen.oneShot, 1);
    assert.equal(first.every((entry) => entry.interrupted === true), true, 'a held frame never pretends to answer');
});


test('a served frame records the pool counters that used to have no reader', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-client-counters-'));
    const file = join(dir, 'health.json');
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = file;
    try {
        resetHealth();
        const service = fakeSubprocess();
        const result = await callWorker({ subprocess: service, binary: 'fake-counters', cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {} });
        closeResidents();
        assert.equal(result.value.status, 'completed');
        const state = healthSnapshot().channels.file;
        assert.equal(state.path, 'resident');
        assert.equal(state.spawns, 1, 'one process paid for this channel');
        assert.equal(state.deaths, 0);
        assert.equal(state.timeouts, 0);
        assert.equal(state.aborts, 0);
        assert.equal(state.restarts, 0, 'a healthy pool reports zero rebuilds instead of staying silent');
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).channels.file.spawns, 1, 'and the number reaches the file, not just memory');
    }
    finally {
        closeResidents();
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(dir, { recursive: true, force: true });
    }
});


test('a cancelled frame reaches the snapshot as an abort, not as silence', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-client-abort-'));
    const file = join(dir, 'health.json');
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = file;
    try {
        resetHealth();
        const service = fakeSubprocess({ delayMs: 400 });
        const controller = new AbortController();
        const pending = callWorker({ subprocess: service, binary: 'fake-abort', cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {}, signal: controller.signal });
        setTimeout(() => controller.abort(), 80);
        const result = await pending;
        closeResidents();
        assert.equal(result.interrupted, true);
        const state = healthSnapshot().channels.file;
        assert.equal(state.aborts, 1, 'the cancellation the operator asked for is counted');
        assert.equal(state.deaths, 0, 'and it is not reported as a dead worker');
        assert.equal(state.timeouts, 0, 'nor as the pool budget expiring');
    }
    finally {
        closeResidents();
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(dir, { recursive: true, force: true });
    }
});


test('counters survive the pool that produced them being discarded', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-client-carry-'));
    const file = join(dir, 'health.json');
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = file;
    try {
        resetHealth();
        const service = fakeSubprocess({ delayMs: 300 });
        const base = { subprocess: service, binary: 'fake-carry', cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {} };
        for (let index = 0; index < 6; index += 1) {
            const controller = new AbortController();
            const pending = callWorker({ ...base, signal: controller.signal });
            setTimeout(() => controller.abort(), 40);
            await pending;
        }
        const tripped = healthSnapshot().channels.file;
        assert.equal(tripped.fallbacks, 1, 'six failures trip the restart limit once');
        assert.equal(tripped.reasons['restart-limit'], 1);
        const last = await callWorker(base);
        closeResidents();
        assert.equal(last.value.status, 'completed', 'the channel answers again on a fresh pool');
        const state = healthSnapshot().channels.file;
        assert.equal(state.restarts, 1, 'the rebuild is counted, not reset with the pool it replaced');
        assert.equal(state.aborts, 6, 'and every cancellation the old pool saw is kept');
    }
    finally {
        closeResidents();
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(dir, { recursive: true, force: true });
    }
});

