import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TRACE_BYTES, traceMarker, traceTarget, traceSpawn } from '../../lib/execution/spawn-trace.js';
import { exchange } from '../../lib/execution/transport.js';

const scratch = join(tmpdir(), 'dsh-ops-spawn-trace-' + process.pid);
const traceFile = join(scratch, 'trace.jsonl');
const marker = join(scratch, 'spawn-trace.on');

function env(overrides = {}) {
    return { DSH_OPS_SPAWN_TRACE_FILE: traceFile, DSH_OPS_SPAWN_TRACE_MARKER: marker, ...overrides };
}

/** Point the real process environment at the scratch paths for the duration of one test. */
function withScratchEnvironment(run) {
    const saved = { marker: process.env.DSH_OPS_SPAWN_TRACE_MARKER, file: process.env.DSH_OPS_SPAWN_TRACE_FILE, on: process.env.DSH_OPS_SPAWN_TRACE };
    process.env.DSH_OPS_SPAWN_TRACE_MARKER = marker;
    process.env.DSH_OPS_SPAWN_TRACE_FILE = traceFile;
    delete process.env.DSH_OPS_SPAWN_TRACE;
    rmSync(scratch, { recursive: true, force: true });
    return Promise.resolve()
        .then(run)
        .finally(() => {
            for (const [key, value] of [['DSH_OPS_SPAWN_TRACE_MARKER', saved.marker], ['DSH_OPS_SPAWN_TRACE_FILE', saved.file], ['DSH_OPS_SPAWN_TRACE', saved.on]]) {
                if (value === undefined) delete process.env[key];
                else process.env[key] = value;
            }
            rmSync(scratch, { recursive: true, force: true });
        });
}

function fakeSubprocess(answer = '{"status":"completed"}', exitCode = 0) {
    return {
        spawn(spec) {
            return {
                done: Promise.resolve({ exitCode, signal: null }),
                collected: {
                    stdout: { readFrom: () => ({ text: answer, lossy: false }) },
                    stderr: { readFrom: () => ({ text: '', lossy: false }) },
                },
            };
        },
    };
}

test('tracing stays off with no environment flag and no marker', () => {
    rmSync(scratch, { recursive: true, force: true });
    assert.equal(traceTarget(env()), undefined);
    traceSpawn({ spawnMs: 1 }, env());
    assert.equal(existsSync(traceFile), false);
});

test('the marker alone turns tracing on', () => {
    mkdirSync(scratch, { recursive: true });
    writeFileSync(marker, '');
    try {
        assert.equal(traceTarget(env()), traceFile);
    }
    finally {
        rmSync(scratch, { recursive: true, force: true });
    }
});

test('the environment flag alone turns tracing on', () => {
    assert.equal(traceTarget(env({ DSH_OPS_SPAWN_TRACE: '1' })), traceFile);
    assert.match(traceTarget({ DSH_OPS_SPAWN_TRACE: '1', DSH_OPS_SPAWN_TRACE_MARKER: marker }), /spawn-trace\.jsonl$/u);
    assert.match(traceMarker({}), /spawn-trace\.on$/u);
});

test('an unwritable target never fails the measured call', () => {
    assert.doesNotThrow(() => traceSpawn({ spawnMs: 1 }, env({ DSH_OPS_SPAWN_TRACE: '1', DSH_OPS_SPAWN_TRACE_FILE: join(scratch, 'missing', 'deep', 'trace.jsonl') })));
});

test('exchange records spawn and wait separately, and still returns the answer', async () => {
    await withScratchEnvironment(async () => {
        mkdirSync(scratch, { recursive: true });
        writeFileSync(marker, '');
        const result = await exchange(fakeSubprocess(), { argv: ['C:/worker.exe'], signal: undefined });
        assert.equal(result.readers, true);
        assert.equal(result.exitCode, 0);
        const lines = readFileSync(traceFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
        assert.equal(lines.length, 1);
        const [line] = lines;
        assert.equal(line.argv, 'C:/worker.exe');
        assert.equal(typeof line.spawnMs, 'number');
        assert.equal(typeof line.waitMs, 'number');
        assert.ok(line.spawnMs >= 0 && line.waitMs >= 0);
        assert.equal(line.exitCode, 0);
        assert.match(line.at, /^\d{4}-\d{2}-\d{2}T/u);
    });
});

test('the trace rotates to a single older generation once it outgrows the cap', () => {
    rmSync(scratch, { recursive: true, force: true });
    mkdirSync(scratch, { recursive: true });
    writeFileSync(marker, '');
    writeFileSync(traceFile, 'x'.repeat(MAX_TRACE_BYTES));
    writeFileSync(traceFile + '.1', 'older');
    traceSpawn({ spawnMs: 7 }, env());
    assert.equal(readFileSync(traceFile + '.1', 'utf8').length, MAX_TRACE_BYTES);
    const lines = readFileSync(traceFile, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    assert.equal(JSON.parse(lines[0]).spawnMs, 7);
});

test('a trace under the cap keeps appending and never creates a generation', () => {
    rmSync(scratch, { recursive: true, force: true });
    mkdirSync(scratch, { recursive: true });
    writeFileSync(marker, '');
    traceSpawn({ spawnMs: 1 }, env());
    traceSpawn({ spawnMs: 2 }, env());
    assert.equal(existsSync(traceFile + '.1'), false);
    assert.equal(readFileSync(traceFile, 'utf8').trim().split('\n').length, 2);
});

test('a rotation that cannot run never fails the measured call', () => {
    assert.doesNotThrow(() => traceSpawn({ spawnMs: 1 }, env({ DSH_OPS_SPAWN_TRACE: '1' })));
});

test('a failing worker is still recorded with its exit code', async () => {
    await withScratchEnvironment(async () => {
        mkdirSync(scratch, { recursive: true });
        writeFileSync(marker, '');
        await exchange(fakeSubprocess('{"error":{"code":"X"}}', 3), { argv: ['worker'] });
        const line = JSON.parse(readFileSync(traceFile, 'utf8').trim());
        assert.equal(line.exitCode, 3);
    });
});

test('a run with its own DSH_HOME keeps its trace paths to itself', () => {
    const env = { DSH_HOME: 'D:/iso-home' };
    assert.match(traceMarker(env), /iso-home[\\/]dsh-ops[\\/]spawn-trace\.on$/);
    assert.match(traceTarget({ ...env, DSH_OPS_SPAWN_TRACE: '1' }), /iso-home[\\/]dsh-ops[\\/]spawn-trace\.jsonl$/);
});