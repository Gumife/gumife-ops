/** The cap has to be reachable, not only writable.
 *
 * `busy` was in the pool from the first day of multi-instance work, and every sample of the
 * host snapshot read 0: unit tests drove the fake endpoint, so nothing proved that a real burst
 * of four commands on a three-instance channel actually hits the ceiling, records the reason and
 * still answers the fourth command through the host path. This test runs the packaged worker.
 */
import './_isolate-state.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn as spawnProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createResidentBash } from '../../lib/shells/resident-bash.js';
import { closeResidents, residentStats } from '../../lib/execution/resident-client.js';
import { healthSnapshot } from '../../lib/execution/resident-health.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BINARY = path.join(ROOT, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
// The bundled payload first: an MSYS bash cannot start inside the host runner on this machine
// (NtCreateDirectoryObject(\BaseNamedObjects\msys-2.0S5-...): 0xC0000022, measured 2026-12-13),
// and these tests are about the pool, not about which shell the operator configured.
const SHELLS = [path.join(ROOT, 'runtime', 'win32-x64', 'niubash', 'niu.exe'), 'C:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/usr/bin/bash.exe'];
const shell = SHELLS.find((candidate) => existsSync(candidate));
const usable = process.platform === 'win32' && existsSync(BINARY) && shell !== undefined;

const pids = [];

/** Adapt a real child process to the host handle shape, for both calls the client can make.
 *
 * The resident path keeps stdin open and decodes frames from the live stream; the host path hands
 * the whole envelope as `stdio.stdin.data`, so a stand-in that only knows one shape turns the
 * fourth command into a worker waiting for EOF instead of an answer.
 */
function spawnAdapter(spec) {
    const child = spawnProcess(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    pids.push(child.pid);
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { err += chunk.toString('utf8'); });
    const batch = spec.stdio?.stdin;
    if (batch && typeof batch === 'object' && typeof batch.data === 'string')
        child.stdin.end(batch.data);
    const done = new Promise((resolve) => {
        child.once('exit', (exitCode, signal) => resolve({ exitCode, signal }));
        child.once('error', () => resolve({ exitCode: null, signal: null }));
    });
    const collected = {
        stdout: { readFrom: () => ({ text: out }) },
        stderr: { readFrom: () => ({ text: err }) },
    };
    return { pid: child.pid, stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, collected, done, terminate: () => child.kill() };
}

test('a fourth command on a three-instance channel is answered by the host path, and says why',
    { skip: !usable, timeout: 90_000 }, async () => {
    closeResidents();
    const env = { ...process.env };
    // `subprocess`, not `spawn`: the fourth command is answered by the host path, and that path
    // goes through `exchange`, which only knows the host service shape.
    const runner = createResidentBash({ binary: BINARY, workdir: ROOT, subprocess: { spawn: spawnAdapter } });
    let answers;
    let stats;
    let health;
    try {
        const started = Date.now();
        // Four commands, three instances, two seconds each: all four are mid-frame when the pool
        // has to decide, so the cap is reached rather than merely configured.
        answers = await Promise.all([1, 2, 3, 4].map((index) => runner.run({
            argv: [shell, '-c', 'sleep 2; echo f' + index + '-done'], env, cwd: ROOT, timeoutMs: 20_000,
        })));
        stats = residentStats();
        health = healthSnapshot();
        assert.ok(Date.now() - started < 20_000, 'the burst finished inside the deadline');
    }
    finally {
        closeResidents();
    }
    answers.forEach((answer, index) => {
        assert.equal(answer.stdout?.text?.trim(), 'f' + (index + 1) + '-done', 'command ' + (index + 1) + ' answered');
    });
    assert.equal(stats.spawns, 3, 'the pool stopped at three instances, not four');
    assert.ok(stats.busy >= 1, 'the fourth command was refused by the cap, not queued');
    assert.equal(stats.frames, 3, 'three frames were served resident');
    assert.ok(pids.length >= 4, 'the fourth command spawned its own one-shot worker');
    assert.equal(health.channels.bash.reasons?.busy ?? 0, 1, JSON.stringify(health.channels.bash.reasons));
    assert.ok(health.channels.bash.fallbacks >= 1, 'the fallback was counted for the operator');
});
