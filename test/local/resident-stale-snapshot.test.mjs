// The health snapshot is written lazily, so after a restart it describes the host that exited.
// These cases pin that the report says so instead of presenting dead counters as current.
import assert from 'node:assert/strict';
import test from 'node:test';
import { processAlive, renderHealth } from '../../lib/cli/resident.js';

const SNAPSHOT = { at: '2026-12-16T11:46:39.000Z', pid: 36388, channels: { bash: { path: 'parent', frames: 3, fallbacks: 0 } } };

test('a snapshot from a process that is gone is marked stale, with what to do about it', () => {
    const text = renderHealth(SNAPSHOT, 'C:/x.json', { stale: true });
    assert.match(text, /stale: pid 36388 is not running; the next bash or file call refreshes it/u);
});

test('a live snapshot carries no stale marker', () => {
    assert.doesNotMatch(renderHealth(SNAPSHOT, 'C:/x.json', { stale: false }), /stale/u);
    assert.doesNotMatch(renderHealth(SNAPSHOT, 'C:/x.json'), /stale/u);
});

test('liveness is decided by the pid, not by a guess', () => {
    assert.equal(processAlive(process.pid), true);
    assert.equal(processAlive(99999999), false);
    assert.equal(processAlive(0), false);
    assert.equal(processAlive('123'), false);
});
