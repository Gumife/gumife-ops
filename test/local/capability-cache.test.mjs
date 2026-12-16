import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { callWorker, closeResidents } from '../../lib/execution/resident-client.js';
import { binaryFingerprint, cacheFile, capabilityVerdict, readCapability, writeCapability } from '../../lib/execution/capability-cache.js';

/** The three shapes this client can ask the host for, with a probe counter. */
function fakeSubprocess(options = {}) {
    const seen = { probe: 0, serve: 0, oneShot: 0 };
    return {
        seen,
        spawn(spec) {
            const tag = spec.argv[1];
            if (tag === '--capabilities') {
                seen.probe += 1;
                const text = JSON.stringify({ protocol: 1, serve: options.serve !== false, version: 'test', ...(options.bash === true ? { bash: true } : {}) });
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
                        if (line.trim() === '')
                            continue;
                        setImmediate(() => output.write(JSON.stringify({ status: 'completed', frame: line }) + '\n'));
                    }
                });
                return { stdin: input, stdout: output, stderr: new PassThrough(), done: new Promise(() => {}), terminate: () => { input.destroy(); output.destroy(); } };
            }
            seen.oneShot += 1;
            return {
                done: Promise.resolve({ exitCode: 0, signal: null }),
                collected: { stdout: { readFrom: () => ({ text: '{"status":"completed","via":"one-shot"}', lossy: false }) }, stderr: { readFrom: () => ({ text: '', lossy: false }) } },
            };
        },
    };
}

function oneShotSpec() {
    return { argv: ['fake-worker'], cwd: '.', stdio: { stdin: { data: 'frame' }, stdout: { maxBytes: 4096 } }, graceMs: 1000 };
}

function workspace(version = 'v1') {
    const dir = mkdtempSync(join(tmpdir(), 'cap-cache-'));
    const binary = join(dir, 'worker-' + version + '.exe');
    writeFileSync(binary, 'binary ' + version);
    return { dir, binary, cache: join(dir, 'capabilities.json') };
}

async function withCache(path, body) {
    const saved = { ...process.env };
    process.env.DSH_OPS_CAPABILITY_CACHE = path;
    try {
        return await body();
    }
    finally {
        process.env = saved;
        closeResidents();
    }
}

function call(service, binary) {
    return callWorker({ subprocess: service, binary, cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {} });
}

test('a recorded verdict is reused after the process forgets it', async () => {
    const { binary, cache } = workspace();
    await withCache(cache, async () => {
        const service = fakeSubprocess();
        const first = await call(service, binary);
        assert.equal(first.value.status, 'completed');
        assert.equal(service.seen.probe, 1);
        closeResidents();
        const second = await call(service, binary);
        assert.equal(second.value.status, 'completed');
        assert.equal(service.seen.probe, 1, 'the cached verdict must replace the probe');
        assert.equal(service.seen.serve, 2, 'the process is rebuilt, the answer is not');
        const stored = JSON.parse(readFileSync(cache, 'utf8'));
        assert.deepEqual(Object.keys(stored), [binaryFingerprint(binary)]);
    });
});

test('a replaced binary is probed again', async () => {
    const { binary, cache } = workspace('v1');
    await withCache(cache, async () => {
        const service = fakeSubprocess();
        await call(service, binary);
        closeResidents();
        writeFileSync(binary, 'binary v2 - rebuilt');
        await call(service, binary);
        assert.equal(service.seen.probe, 2, 'a new hash must not inherit the old verdict');
    });
});

function callBash(service, binary) {
    return callWorker({ subprocess: service, binary, cwd: '.', spec: oneShotSpec(), input: 'frame', timeoutMs: 5000, graceMs: 100, config: {}, channel: 'bash' });
}

test('an entry written before a channel existed is re-asked, not read as no', async () => {
    // Measured in the host on 2026-12-08: the previous plugin version recorded {serve:true}
    // for a payload that does support the bash channel, and every shell call after the
    // upgrade stayed one-shot because the entry is keyed by the binary and never expires.
    const { binary, cache } = workspace();
    writeFileSync(cache, JSON.stringify({ [binaryFingerprint(binary)]: { serve: true, at: '2026-12-08T09:54:21.891Z' } }));
    await withCache(cache, async () => {
        const service = fakeSubprocess({ bash: true });
        const first = await callBash(service, binary);
        assert.equal(first.value.status, 'completed');
        assert.equal(service.seen.probe, 1, 'the missing answer is asked for once');
        assert.equal(service.seen.serve, 1, 'and the command runs on the resident worker');
        assert.equal(JSON.parse(readFileSync(cache, 'utf8'))[binaryFingerprint(binary)].bash, true, 'the answer is recorded');
        closeResidents();
        await callBash(service, binary);
        assert.equal(service.seen.probe, 1, 'the rewritten entry is a hit, not a second probe');
    });
});

test('a recorded no for a channel stays a no', async () => {
    const { binary, cache } = workspace();
    await withCache(cache, async () => {
        writeCapability({ binary, serve: true, bash: false, env: { DSH_OPS_CAPABILITY_CACHE: cache }, argv1: '' });
        const service = fakeSubprocess({ bash: true });
        const first = await callBash(service, binary);
        assert.equal(first.value.via, 'one-shot');
        assert.equal(service.seen.probe, 0, 'an explicit no is an answer');
    });
});

test('the verdict distinguishes hit, miss and never asked', () => {
    assert.equal(capabilityVerdict(undefined, 'serve'), 'miss');
    assert.equal(capabilityVerdict({ serve: true, bash: true }, 'bash'), 'hit');
    assert.equal(capabilityVerdict({ serve: true, bash: false }, 'bash'), 'miss');
    assert.equal(capabilityVerdict({ serve: true, bash: undefined }, 'bash'), 'unknown');
    assert.equal(capabilityVerdict({ serve: false, bash: undefined }, 'serve'), 'miss');
});

test('readCapability keeps a missing field missing', () => {
    const file = mkdtempSync(join(tmpdir(), 'cap-read-'));
    const path = join(file, 'capabilities.json');
    writeFileSync(path, JSON.stringify({ old: { serve: true, at: 'x' }, stated: { serve: true, bash: false, at: 'y' } }));
    const env = { DSH_OPS_CAPABILITY_CACHE: path };
    const stale = readCapability({ binary: 'unused', fingerprint: 'old', env, argv1: '' });
    assert.equal(stale.bash, undefined, 'absent must not be read as false');
    const stated = readCapability({ binary: 'unused', fingerprint: 'stated', env, argv1: '' });
    assert.equal(stated.bash, false);
});

test('a damaged cache is an empty cache', async () => {
    const { binary, cache } = workspace();
    writeFileSync(cache, '{not json');
    await withCache(cache, async () => {
        const service = fakeSubprocess();
        const result = await call(service, binary);
        assert.equal(result.value.status, 'completed');
        assert.equal(service.seen.probe, 1);
        assert.equal(JSON.parse(readFileSync(cache, 'utf8'))[binaryFingerprint(binary)].serve, true);
    });
});

test('a probe that failed is not an answer, so the next process asks again', async () => {
    const { binary, cache } = workspace();
    await withCache(cache, async () => {
        // The probe folds a transient failure (EMFILE, a timeout, a non-zero exit) into
        // "no answer". Writing that down once used to disable the file channel until the
        // worker binary changed: one bad moment became a permanent one.
        const service = fakeSubprocess({ serve: false });
        const first = await call(service, binary);
        assert.equal(first.value.via, 'one-shot');
        assert.equal(service.seen.probe, 1);
        assert.equal(existsSync(cache) ? JSON.parse(readFileSync(cache, 'utf8'))[binaryFingerprint(binary)] : undefined, undefined, 'a failed probe writes nothing');
        closeResidents();
        await call(service, binary);
        assert.equal(service.seen.probe, 2, 'the next process asks again');
        assert.equal(service.seen.oneShot, 2);
    });
});

test('a recorded no for serve is re-asked, because older builds wrote failures down as no', async () => {
    const { binary, cache } = workspace();
    writeFileSync(cache, JSON.stringify({ [binaryFingerprint(binary)]: { serve: false, at: '2026-12-10T00:00:00.000Z' } }));
    await withCache(cache, async () => {
        const service = fakeSubprocess();
        const result = await call(service, binary);
        assert.equal(service.seen.probe, 1, 'a poisoned no is re-asked');
        assert.equal(service.seen.serve, 1, 'the re-asked yes puts the call on the resident path');
        assert.equal(result.value.status, 'completed');
        closeResidents();
    });
});

test('the off switch re-probes every process', async () => {
    const { binary, cache } = workspace();
    const saved = { ...process.env };
    process.env.DSH_OPS_CAPABILITY_CACHE = 'off';
    try {
        const service = fakeSubprocess();
        await call(service, binary);
        closeResidents();
        await call(service, binary);
        assert.equal(service.seen.probe, 2);
        assert.equal(readCapability({ binary, env: { DSH_OPS_CAPABILITY_CACHE: cache } }), undefined);
    }
    finally {
        process.env = saved;
        closeResidents();
    }
});

test('a binary that cannot be hashed is never cached', async () => {
    const { dir, cache } = workspace();
    await withCache(cache, async () => {
        const service = fakeSubprocess();
        const missing = join(dir, 'never-built.exe');
        await call(service, missing);
        assert.equal(service.seen.probe, 1);
        assert.equal(binaryFingerprint(missing), undefined);
        closeResidents();
        await call(service, missing);
        assert.equal(service.seen.probe, 2, 'without a hash the probe cannot be skipped');
    });
});

test('the file keeps at most eight verdicts', async () => {
    const { dir, cache } = workspace();
    for (let index = 0; index < 12; index += 1) {
        writeCapability({ binary: 'unused', serve: true, fingerprint: 'sha-' + String(index).padStart(2, '0'), env: { DSH_OPS_CAPABILITY_CACHE: cache }, argv1: '' });
    }
    const stored = JSON.parse(readFileSync(cache, 'utf8'));
    assert.equal(Object.keys(stored).length, 8);
    assert.ok(readCapability({ binary: 'x', env: { DSH_OPS_CAPABILITY_CACHE: cache }, fingerprint: 'sha-11', argv1: '' })?.serve === true);
    assert.equal(readCapability({ binary: 'x', env: { DSH_OPS_CAPABILITY_CACHE: cache }, fingerprint: 'sha-00', argv1: '' }), undefined);
});

test('simultaneous first calls pay for one probe, not one each', async () => {
    const { binary, cache } = workspace();
    await withCache(cache, async () => {
        const service = fakeSubprocess();
        // The pool exists for bursts: three calls arriving together used to run three
        // probes and three read-modify-write rounds over the same cache file.
        await Promise.all([call(service, binary), call(service, binary), call(service, binary)]);
        assert.equal(service.seen.probe, 1);
        closeResidents();
    });
});

test('a run with its own DSH_HOME keeps its capability verdict to itself', () => {
    // The cache holds the verdict that can disable the resident path, so a probe with a
    // temporary home must not leave that verdict in the operator's state directory.
    assert.match(cacheFile({ DSH_HOME: 'D:/iso-home' }, 'app.mjs'), /iso-home[\\/]dsh-ops[\\/]capabilities\.json$/);
    assert.equal(cacheFile({ DSH_HOME: 'D:/iso-home', DSH_OPS_CAPABILITY_CACHE: 'off' }, 'app.mjs'), undefined);
    assert.equal(cacheFile({ DSH_HOME: 'D:/iso-home' }, 'probe.test.mjs'), undefined);
});