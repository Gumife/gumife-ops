/** The live view: one line per change, deltas in brackets, a heartbeat when nothing moves. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { watchResident } from '../../lib/cli/resident-watch.js';

const snapshot = (frames, extra = {}) => ({
    at: '2026-12-09T00:00:00.000Z',
    pid: 42,
    channels: { bash: { path: 'resident', frames, deaths: 0, aborts: 0, timeouts: 0, restarts: 0, instances: 1, peak: 1, ...extra } },
});

function driver(snapshots, options = {}) {
    let index = 0;
    let tick = 0;
    const lines = [];
    const run = watchResident({
        file: 'fixture.json',
        read: () => ({ value: snapshots[Math.min(index++, snapshots.length - 1)] }),
        print: (line) => lines.push(line),
        now: () => { tick += 1; return tick * 1000; },
        sleep: async () => {},
        intervalMs: 1000,
        maxTicks: options.maxTicks ?? snapshots.length,
        ...options.extra,
    });
    return { run, lines };
}

test('a changed counter prints once, with its delta', async () => {
    const { run, lines } = driver([snapshot(10), snapshot(10), snapshot(12, { aborts: 1 })]);
    const result = await run;
    assert.equal(result.ticks, 3);
    assert.match(lines[0], /watching fixture\.json every 1000 ms; Ctrl\+C to stop/);
    assert.match(lines[1], /bash resident f10 d0 a0 t0 r0 inst 1\/1/);
    assert.equal(lines.length, 3, 'the unchanged tick prints nothing');
    assert.match(lines[2], /f12\(\+2\)/, 'the delta rides on the counter');
    assert.match(lines[2], /a1\(\+1\)/);
    assert.equal(result.printed, 2, 'two tick lines; the header is not counted');
});

test('a missing snapshot is reported once, then the first frame replaces it', async () => {
    let index = 0;
    const lines = [];
    const result = await watchResident({
        file: 'fixture.json',
        read: () => { index += 1; return index < 3 ? { missing: 'no snapshot yet' } : { value: snapshot(3) }; },
        print: (line) => lines.push(line),
        now: () => index * 1000,
        sleep: async () => {},
        maxTicks: 4,
    });
    assert.equal(result.ticks, 4);
    assert.equal(lines.filter((line) => line.includes('no snapshot yet')).length, 1, 'the same absence is not repeated');
    assert.match(lines[lines.length - 1], /bash resident f3/);
});

test('nothing moving still gets a heartbeat', async () => {
    const { run, lines } = driver([snapshot(5), snapshot(5), snapshot(5)], { extra: { heartbeatMs: 60000 } });
    await run;
    assert.equal(lines.length, 2, 'header plus one line: the first tick and no repeats');
    const beat = await driver([snapshot(5), snapshot(5), snapshot(5)], { extra: { heartbeatMs: 0 } }).run;
    assert.ok(beat.printed >= 3, 'a zero heartbeat says something on every tick');
});

test('an abort stops the loop between ticks', async () => {
    const controller = new AbortController();
    let ticks = 0;
    const result = await watchResident({
        file: 'fixture.json',
        read: () => { ticks += 1; if (ticks === 2) controller.abort(); return { value: snapshot(ticks) }; },
        print: () => {},
        now: () => ticks * 1000,
        sleep: async () => {},
        intervalMs: 1000,
        signal: controller.signal,
        maxTicks: 50,
    });
    assert.equal(result.ticks, 2, 'the tick that aborts is the last one');
});

test('the real reader reports a snapshot written to disk', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-watch-'));
    const file = join(dir, 'resident-health.json');
    writeFileSync(file, JSON.stringify(snapshot(7)));
    const lines = [];
    try {
        const result = await watchResident({ file, print: (line) => lines.push(line), sleep: async () => {}, maxTicks: 1 });
        assert.equal(result.printed, 1, 'one tick line; the header is not counted');
        assert.match(lines[1], /bash resident f7/);
    }
    finally { rmSync(dir, { recursive: true, force: true }); }
});
test('the kept-alive shell and an unused channel are not called one-shots', async () => {
    const parent = snapshot(4, { path: 'parent' });
    const unused = { at: '2026-12-09T00:00:00.000Z', pid: 42, channels: { bash: { frames: 0 } } };
    const { run, lines } = driver([parent, unused]);
    await run;
    assert.match(lines[1], /bash parent f4/, 'a parent shell is the fast path, not the slow one');
    assert.doesNotMatch(lines[1], /ONE-SHOT/, 'calling it one-shot says the fast path is off when it is on');
    assert.match(lines[2], /bash unused f0/, 'a channel that recorded no path was never used');
});
