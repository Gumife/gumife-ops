import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createResident } from '../../lib/execution/resident.js';
import { PERSIST, recordPool, resetHealth } from '../../lib/execution/resident-health.js';

const endpoint = new URL('./fixtures/resident-endpoint.mjs', import.meta.url);

/** Minimal adapter from the host subprocess handle shape to a real child process. */
function nodeSpawn() {
    const child = spawn(process.execPath, [endpoint.pathname.replace(/^\/(\w:)/, '$1')], { stdio: ['pipe', 'pipe', 'pipe'] });
    const done = new Promise((resolve) => {
        child.on('exit', (exitCode, signal) => resolve({ exitCode, signal }));
    });
    return { pid: child.pid, stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, done, terminate: () => child.kill() };
}

function resident() {
    return createResident({ spawn: nodeSpawn, spec: {} });
}

const alive = (pid) => {
    try { process.kill(pid, 0); return true; }
    catch { return false; }
};

const waitFor = async (predicate, timeoutMs) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (predicate()) return true;
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    return predicate();
};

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

test('a frame that finds the only process busy reports busy instead of queueing', async () => {
    const worker = resident();
    const slow = worker.request(JSON.stringify({ op: 'slow', ms: 300 }), { timeoutMs: 5000 });
    const second = await worker.request(JSON.stringify({ op: 'ping' }), { timeoutMs: 5000 });
    const first = await slow;
    worker.close();
    assert.equal(second.busy, true, 'the caller must learn the cap was reached, not wait on it');
    assert.equal(second.value, undefined);
    assert.equal(worker.stats().busy, 1);
    assert.equal(first.value.status, 'completed');
    assert.equal(worker.stats().spawns, 1);
    assert.equal(worker.stats().peak, 1, 'the cap held the pool at one process');
});

test('a concurrent frame gets its own instance when the cap allows it', async () => {
    const worker = createResident({ spawn: nodeSpawn, spec: {}, maxInstances: 3 });
    const results = await Promise.all([
        worker.request(JSON.stringify({ op: 'ping', payload: 'a' }), { timeoutMs: 5000 }),
        worker.request(JSON.stringify({ op: 'ping', payload: 'b' }), { timeoutMs: 5000 }),
        worker.request(JSON.stringify({ op: 'ping', payload: 'c' }), { timeoutMs: 5000 }),
    ]);
    const during = worker.stats();
    worker.close();
    assert.deepEqual(results.map((entry) => entry.value.echo), ['a', 'b', 'c']);
    assert.deepEqual(results.map((entry) => entry.value.served), [1, 1, 1], 'each instance starts from a clean state');
    assert.equal(during.spawns, 3, 'one process per concurrent frame, never a shared queue');
    assert.equal(during.busy, 0);
    assert.equal(during.instances, 3, 'three processes were alive at once');
    assert.equal(worker.stats().instances, 0, 'closing leaves no process counted');
    assert.equal(worker.stats().peak, 3, 'the peak survives the pool going away');
});

test('an extra instance leaves on its short idle window while the first one stays', async () => {
    const pids = [];
    const spawnWithPid = () => {
        const handle = nodeSpawn();
        pids.push(handle.pid);
        return handle;
    };
    const worker = createResident({ spawn: spawnWithPid, spec: {}, maxInstances: 2, idleMs: 30_000, overflowIdleMs: 1500 });
    const first = await worker.request(JSON.stringify({ op: 'ping' }), { timeoutMs: 5000 });
    const slow = worker.request(JSON.stringify({ op: 'slow', ms: 400 }), { timeoutMs: 5000 });
    const extra = await worker.request(JSON.stringify({ op: 'ping' }), { timeoutMs: 5000 });
    await slow;
    assert.equal(first.value.served, 1);
    assert.equal(extra.value.served, 1, 'the extra frame was answered by a second process');
    assert.equal(pids.length, 2);
    assert.equal(alive(pids[1]), true);
    assert.equal(await waitFor(() => !alive(pids[1]), 8000), true, 'the overflow instance is reclaimed');
    assert.equal(alive(pids[0]), true, 'the first instance keeps its long window');
    assert.equal(worker.stats().idleCloses, 1);
    assert.equal(worker.stats().peak, 2, 'the overflow instance is part of the peak');
    assert.equal(worker.stats().instances, 1, 'the reclamation is visible, not just the pid dying');
    worker.close();
});


test('a worker killed between frames is a death, not just a silent new spawn', async () => {
    const handles = [];
    const worker = createResident({ spawn: () => { const handle = nodeSpawn(); handles.push(handle); return handle; }, spec: {} });
    try {
        const first = await worker.request(JSON.stringify({ op: 'ping' }));
        assert.equal(first.value.status, 'completed');
        assert.equal(worker.stats().deaths, 0, 'a healthy frame is not a death');
        process.kill(handles[0].pid);
        assert.equal(await waitFor(() => worker.stats().deaths === 1, 5000), true, 'the exit is counted once, outside any frame');
        const second = await worker.request(JSON.stringify({ op: 'ping' }));
        assert.equal(second.value.status, 'completed');
        assert.equal(worker.stats().spawns, 2, 'and the next frame pays for a new process');
        assert.equal(worker.stats().deaths, 1, 'not two: only the exit is a death');
    }
    finally {
        worker.close();
    }
});


test('a frame the caller cancels is an abort, not a death', async () => {
    const worker = resident();
    const controller = new AbortController();
    const slow = worker.request(JSON.stringify({ op: 'slow', ms: 3000 }), { timeoutMs: 5000, signal: controller.signal });
    setTimeout(() => controller.abort(), 80);
    const result = await slow;
    const stats = worker.stats();
    worker.close();
    assert.equal(result.interrupted, true);
    assert.equal(stats.aborts, 1, 'the cancelled frame is counted where it was cancelled');
    assert.equal(stats.deaths, 0, 'retiring on purpose is not a death');
    assert.equal(stats.timeouts, 0, 'and it is not the pool budget expiring either');
});


test('stderr belongs to one frame, not to the process history', async () => {
    let handle;
    const worker = createResident({
        spawn: () => {
            const stdin = new PassThrough();
            const stdout = new PassThrough();
            const stderr = new PassThrough();
            stdin.resume();
            handle = { stdin, stdout, stderr, done: new Promise(() => {}), terminate() {} };
            return handle;
        },
        spec: {},
    });
    const first = worker.request('{"frame":1}', { timeoutMs: 2000, graceMs: 100 });
    handle.stderr.write('WARN from frame 1' + String.fromCharCode(10));
    handle.stdout.write('{"status":"completed","frame":1}' + String.fromCharCode(10));
    const one = await first;
    assert.equal(one.value.status, 'completed');
    // The process keeps running, but its stderr history belongs to earlier frames: charging
    // it to the next failing frame blamed a command for warnings it never produced.
    const second = worker.request('{"frame":2}', { timeoutMs: 100, graceMs: 50 });
    const two = await second;
    assert.equal(two.interrupted, true);
    assert.equal(two.stderr, '');
    worker.close();
});

test('an idle window that fires mid-frame does not lose the reclaim', async () => {
    const worker = createResident({ spawn: nodeSpawn, spec: {}, idleMs: 250 });
    const slow = worker.request(JSON.stringify({ op: 'slow', ms: 400 }));
    await new Promise(resolve => setTimeout(resolve, 320));
    const during = worker.stats();
    assert.equal(during.idleCloses, 0, 'a busy instance must not be reclaimed mid-frame');
    assert.equal(during.instances, 1);
    const result = await slow;
    assert.equal(result.value.status, 'completed');
    await waitFor(() => worker.stats().instances === 0, 3000);
    const after = worker.stats();
    assert.equal(after.instances, 0, 'the window has to be given again once the frame landed');
    assert.equal(after.idleCloses, 1);
    worker.close();
});
test('a retired instance is written to the snapshot, not left at the old width', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-pool-health-'));
    const file = join(dir, 'health.json');
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = file;
    try {
        resetHealth();
        const worker = createResident({
            spawn: nodeSpawn, spec: {}, idleMs: 200,
            onInstances: () => recordPool('bash', { instances: worker.stats().instances, peak: worker.stats().peak }),
        });
        await worker.request(JSON.stringify({ op: 'ping' }));
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).channels.bash.instances, 1);
        await waitFor(() => worker.stats().instances === 0, 3000);
        // Read straight away, without waiting for the reap: the retirement itself has to be the
        // write. Waiting also passes when the process exit is what announces, which is a snapshot
        // that lags a terminate that never returns.
        const written = JSON.parse(readFileSync(file, 'utf8'));
        assert.equal(written.channels.bash.instances, 0, 'retirement has to reach disk without another frame');
        assert.equal(written.channels.bash.peak, 1, 'the peak is history and stays');
        worker.close();
    }
    finally {
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(dir, { recursive: true, force: true });
    }
});

// The exit path announces the width too: a death that no retirement asked for is still a pool that
// got smaller, and the snapshot is the only place an operator sees it.
test('a death with no retirement reaches the snapshot too', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-pool-health-'));
    const file = join(dir, 'health.json');
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = file;
    let worker;
    try {
        // A pool an earlier test closed can still announce its death (width 0) after this test
        // resets, and that write landed before the first frame. Let the previous generation
        // finish dying, then start from a clean snapshot.
        await new Promise((resolve) => setTimeout(resolve, 200));
        resetHealth();
        // The snapshot throttles pool writes to one per window; an earlier test in this file may
        // have just spent it, which made this assertion depend on test order. Drive the clock
        // instead of hoping the window is open.
        const previousWindow = PERSIST.frameMs;
        PERSIST.frameMs = 0;
        // A long idle window keeps the process alive after its frame: this test is about the exit
        // path, not about the idle timer retiring the instance first.
        worker = createResident({
            spawn: nodeSpawn, spec: {}, idleMs: 5000,
            onInstances: () => recordPool('bash', { instances: worker.stats().instances, peak: worker.stats().peak }),
        });
        await worker.request(JSON.stringify({ op: 'ping' }));
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).channels.bash.instances, 1);
        await worker.request(JSON.stringify({ op: 'die' }));
        const reached = await waitFor(() => {
            try { return JSON.parse(readFileSync(file, 'utf8')).channels.bash.instances === 0; }
            catch { return false; }
        }, 5000);
        assert.equal(reached, true, 'the exit announces the width, not only retire()');
        PERSIST.frameMs = previousWindow;
    }
    finally {
        // A failing assertion above must not leave the endpoint running: an open handle keeps the
        // test runner alive and the whole suite hangs instead of reporting.
        worker?.close();
        if (previous === undefined)
            delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else
            process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(dir, { recursive: true, force: true });
    }
});


// The exact case the snapshot has to survive: terminate() returns, the process never does. Waiting
// for the reap to announce would leave the width at 1 for as long as that process lives, and the
// snapshot is the only place an operator reads the number.
test('a retirement reaches the snapshot when the process never settles', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-pool-health-'));
    const file = join(dir, 'health.json');
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = file;
    let worker;
    try {
        resetHealth();
        const endless = new Promise(() => { });
        const stubSpawn = () => {
            const stdout = new PassThrough();
            const stdin = new PassThrough();
            let buffered = '';
            stdin.on('data', (chunk) => {
                buffered += String(chunk);
                const index = buffered.indexOf('\n');
                if (index < 0)
                    return;
                const line = buffered.slice(0, index);
                buffered = buffered.slice(index + 1);
                const frame = JSON.parse(line);
                stdout.write(JSON.stringify({ requestId: frame.requestId, status: 'completed' }) + '\n');
            });
            return { pid: 1, stdin, stdout, stderr: new PassThrough(), done: endless, terminate() { } };
        };
        worker = createResident({
            spawn: stubSpawn, spec: {}, idleMs: 100,
            onInstances: () => recordPool('bash', { instances: worker.stats().instances, peak: worker.stats().peak }),
        });
        const answer = await worker.request(JSON.stringify({ op: 'ping' }));
        assert.equal(answer.value.status, 'completed');
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).channels.bash.instances, 1);
        assert.equal(await waitFor(() => worker.stats().instances === 0, 3000), true);
        assert.equal(JSON.parse(readFileSync(file, 'utf8')).channels.bash.instances, 0, 'the retirement itself writes; the reap never comes');
    }
    finally {
        worker?.close();
        if (previous === undefined)
            delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else
            process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(dir, { recursive: true, force: true });
    }
});
