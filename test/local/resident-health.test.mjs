/** The counters exist so a silent fallback has somewhere to be visible. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PERSIST, degraded, healthFile, healthSnapshot, recordFallback, recordFrame, recordParentFrame, recordPool, resetHealth } from '../../lib/execution/resident-health.js';

test('a served frame puts the channel on the resident path', () => {
    resetHealth();
    recordFrame('file');
    const snapshot = healthSnapshot();
    assert.equal(snapshot.channels.file.path, 'resident');
    assert.equal(snapshot.channels.file.frames, 1);
    assert.equal(degraded('file'), undefined);
});

test('pool counters ride along so a burst leaves a number behind', () => {
    resetHealth();
    recordFrame('bash');
    recordPool('bash', { instances: 2, peak: 2, busy: 0 });
    assert.equal(healthSnapshot().channels.bash.instances, 2);
    assert.equal(healthSnapshot().channels.bash.peak, 2);
    recordPool('bash', { instances: 1, peak: 2, busy: 1 });
    const state = healthSnapshot().channels.bash;
    assert.equal(state.instances, 1, 'the width follows the pool down again');
    assert.equal(state.peak, 2, 'a later narrow pool must not lower the peak');
    assert.equal(state.busy, 1, 'reaching the cap is counted, not guessed');
    recordPool('bash', undefined);
    assert.equal(healthSnapshot().channels.bash.instances, 1, 'no counters means nothing to say');
});

test('a pool width is on disk as soon as it changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-health-pool-'));
    const file = join(dir, 'health.json');
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = file;
    try {
        resetHealth();
        recordPool('bash', { instances: 2, peak: 2, busy: 0 });
        const written = JSON.parse(readFileSync(file, 'utf8'));
        assert.equal(written.channels.bash.instances, 2);
        assert.equal(written.channels.bash.peak, 2);
    }
    finally {
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(dir, { recursive: true, force: true });
    }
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

test('a served frame is written at once, then at most every five seconds', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-health-rate-'));
    const file = join(dir, 'health.json');
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = file;
    try {
        resetHealth();
        recordFrame('file');
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).channels.file.frames, 1, 'the first frame is on disk');
        recordFrame('file');
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).channels.file.frames, 1, 'the second frame is coalesced');
        assert.equal(healthSnapshot().channels.file.frames, 2, 'but it is still counted in memory');
        const kept = PERSIST.frameMs;
        PERSIST.frameMs = 0;
        try {
            recordFrame('file');
        }
        finally {
            PERSIST.frameMs = kept;
        }
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).channels.file.frames, 3, 'a frame past the window is written');
    }
    finally {
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a fallback is written immediately, inside the frame window too', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-health-fallback-'));
    const file = join(dir, 'health.json');
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = file;
    try {
        resetHealth();
        recordFrame('bash');
        resetHealth();
        recordFallback('bash', 'busy');
        recordFallback('bash', 'busy');
        const written = JSON.parse(readFileSync(file, 'utf8'));
        assert.equal(written.channels.bash.fallbacks, 2);
        assert.equal(written.channels.bash.path, 'one-shot');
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
    // A run with its own home (a probe, a sandbox) must not read or write the operator's.
    assert.match(healthFile({ DSH_HOME: 'D:/iso-home' }, 'app.mjs'), /iso-home[\\/]dsh-ops[\\/]resident-health\.json$/);
});

test('deaths and rebuilds are counted, not just pool width', () => {
    resetHealth();
    recordPool('bash', { instances: 1, peak: 2, busy: 0, spawns: 3, deaths: 1, timeouts: 0, aborts: 1, restarts: 2 });
    const state = healthSnapshot().channels.bash;
    assert.equal(state.spawns, 3, 'a channel that rebuilt three times reads as three');
    assert.equal(state.deaths, 1);
    assert.equal(state.timeouts, 0);
    assert.equal(state.aborts, 1, 'a cancelled frame is its own number, not a death');
    assert.equal(state.restarts, 2, 'the pool calls it restartLimit, the snapshot calls it restarts');
    recordPool('bash', { spawns: 4 });
    assert.equal(healthSnapshot().channels.bash.spawns, 4, 'one changed counter is enough to move the record');
    assert.equal(healthSnapshot().channels.bash.deaths, 1, 'fields left out of the update keep their value');
});

test('a pool change inside the window waits, an empty pool does not', () => {
    const home = mkdtempSync(join(tmpdir(), 'ops-health-throttle-'));
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = join(home, 'health.json');
    try {
        const { existsSync } = fs;
        resetHealth();
        recordPool('bash', { instances: 2, peak: 2, busy: 0 });
        const file = process.env.DSH_OPS_RESIDENT_HEALTH;
        const first = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
        recordPool('bash', { instances: 3, peak: 3, busy: 0 });
        const second = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
        assert.equal(second, first, 'a width change inside the window is held, not written');
        assert.equal(healthSnapshot().channels.bash.instances, 3, 'the memory copy is already current');
        recordPool('bash', { instances: 0, peak: 3, busy: 0 });
        assert.ok(existsSync(file), 'a retirement writes at once');
        const third = JSON.parse(readFileSync(file, 'utf8'));
        assert.equal(third.channels.bash.instances, 0, 'a retirement is written at once');
    }
    finally {
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(home, { recursive: true, force: true });
        resetHealth();
    }
});

test('a parent frame lands on the same channel, and the worker can take it back', () => {
    const home = mkdtempSync(join(tmpdir(), 'ops-health-parent-'));
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = join(home, 'health.json');
    try {
        resetHealth();
        recordParentFrame('bash');
        const first = JSON.parse(readFileSync(join(home, 'health.json'), 'utf8'));
        assert.equal(first.channels.bash.path, 'parent');
        assert.equal(first.channels.bash.frames, 1);
        recordFrame('bash');
        const second = JSON.parse(readFileSync(join(home, 'health.json'), 'utf8'));
        assert.equal(second.channels.bash.path, 'resident', 'the path that answered last wins');
        assert.equal(second.channels.bash.frames, 2);
    }
    finally {
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(home, { recursive: true, force: true });
        resetHealth();
    }
});
