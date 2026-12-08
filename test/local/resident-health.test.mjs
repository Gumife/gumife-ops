/** The counters exist so a silent fallback has somewhere to be visible. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { degraded, healthFile, healthSnapshot, recordFallback, recordFrame, resetHealth } from '../../lib/execution/resident-health.js';

test('a served frame puts the channel on the resident path', () => {
    resetHealth();
    recordFrame('file');
    const snapshot = healthSnapshot();
    assert.equal(snapshot.channels.file.path, 'resident');
    assert.equal(snapshot.channels.file.frames, 1);
    assert.equal(degraded('file'), undefined);
});

test('a fallback records its reason and marks the channel degraded', () => {
    resetHealth();
    recordFallback('bash', 'capability-off');
    recordFallback('bash', 'capability-off');
    recordFallback('bash', 'busy');
    const state = healthSnapshot().channels.bash;
    assert.equal(state.path, 'one-shot');
    assert.equal(state.fallbacks, 3);
    assert.deepEqual(state.reasons, { 'capability-off': 2, busy: 1 });
    assert.equal(state.lastReason, 'busy');
    assert.equal(degraded('bash'), 'busy');
});

test('a frame after a fallback clears the degraded state', () => {
    resetHealth();
    recordFallback('bash', 'busy');
    recordFrame('bash');
    assert.equal(degraded('bash'), undefined);
    assert.equal(healthSnapshot().channels.bash.fallbacks, 1, 'history is kept, the current path is not');
});

test('the snapshot is written to an explicit file when one is named', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-health-'));
    const file = join(dir, 'health.json');
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = file;
    try {
        resetHealth();
        recordFallback('file', 'probe-failed');
        const written = JSON.parse(readFileSync(file, 'utf8'));
        assert.equal(written.channels.file.lastReason, 'probe-failed');
        assert.equal(typeof written.pid, 'number');
    }
    finally {
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a test run never writes the operator state directory', () => {
    assert.equal(healthFile({}, 'E:/x/resident.test.mjs'), undefined);
    assert.equal(healthFile({ NODE_TEST_CONTEXT: 'child' }, 'anything'), undefined);
    assert.equal(healthFile({ DSH_OPS_RESIDENT_HEALTH: 'off' }, 'x'), undefined);
    assert.equal(healthFile({ DSH_OPS_RESIDENT_HEALTH: 'C:/tmp/h.json' }, 'x'), 'C:/tmp/h.json');
    assert.match(healthFile({}, 'app.mjs'), /resident-health\.json$/);
});
