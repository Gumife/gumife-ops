// The idle window is the one behaviour a fast suite cannot see: it fires half an hour
// after the last frame in the host, so nothing exercised it and only the constant was
// ever checked. This drives the real packaged worker through the real client with a short
// window and watches the process leave the process table, so the path that reclaims a
// quiet session - armIdle, terminate, stats.idleCloses - is pinned end to end.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createResident } from '../../lib/execution/resident.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const binary = path.join(root, 'runtime', process.platform + '-' + process.arch, 'dsh-ops-worker.exe');
const payload = process.platform === 'win32' && existsSync(binary) ? binary : undefined;

/** The host's SubprocessHandle shape, rebuilt on node:child_process. */
function adapter(spec, started) {
    const child = spawn(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    started.push(child.pid);
    const done = new Promise((resolve) => {
        let settled = false;
        const finish = (outcome) => { if (!settled) { settled = true; resolve(outcome); } };
        child.on('exit', (code, signal) => finish({ exitCode: code, signal }));
        child.on('error', (error) => finish({ exitCode: null, reason: error.message }));
    });
    return { stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, done, terminate: () => child.kill() };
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

test('a quiet resident process leaves after its idle window and is counted', { skip: !payload && 'packaged win32 worker not present' }, async () => {
    const started = [];
    const resident = createResident({
        spawn: (spec) => adapter(spec, started),
        spec: { argv: [payload, '--serve'], cwd: root },
        idleMs: 2000,
    });
    try {
        const frame = JSON.stringify({
            version: 1,
            requestId: 'idle-1',
            component: 'file',
            budget: { timeoutMs: 10000, maxBytes: 65536 },
            request: { tool: 'stat', path: path.join(root, 'package.json') },
        }) + '\n';
        const answer = await resident.request(frame, { timeoutMs: 10000 });
        assert.equal(answer.interrupted, false, 'the worker answered the frame before idling');
        const pid = started[0];
        assert.equal(typeof pid, 'number');
        assert.equal(alive(pid), true, 'the process is alive right after its frame');
        assert.equal(resident.stats().idleCloses, 0);
        assert.equal(await waitFor(() => !alive(pid), 12000), true, 'the idle window reclaims the process');
        assert.equal(resident.stats().idleCloses, 1, 'the reclaim is counted once');
        assert.equal(resident.stats().spawns, 1, 'reclaiming did not spawn a replacement');
    }
    finally {
        resident.close();
    }
});
