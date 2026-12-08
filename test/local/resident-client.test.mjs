import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { callWorker, closeResidents, residentStats } from '../../lib/execution/resident-client.js';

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
                        setImmediate(() => output.write(JSON.stringify({ status: 'completed', frame }) + '\n'));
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
