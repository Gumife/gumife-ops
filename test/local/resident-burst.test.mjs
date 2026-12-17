/** A burst must really open a second process, not merely report that it could.
 *
 * The unit tests drive a node endpoint, so they prove the pool logic and nothing about
 * the shipped payload: the frame loop, the bash tool and the real spawn cost only exist
 * there. This test runs the packaged Windows worker through the same client the host uses,
 * and checks the one number a queue cannot produce: how long the second command waited
 * while the first one was still sleeping.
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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BINARY = path.join(ROOT, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
// The bundled payload first: an MSYS bash cannot start inside the host runner on this machine
// (NtCreateDirectoryObject(\BaseNamedObjects\msys-2.0S5-...): 0xC0000022, measured 2026-12-13),
// and these tests are about the pool, not about which shell the operator configured.
const SHELLS = [path.join(ROOT, 'runtime', 'win32-x64', 'niubash', 'niu.exe'), 'C:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/usr/bin/bash.exe'];
const shell = SHELLS.find((candidate) => existsSync(candidate));
const usable = process.platform === 'win32' && existsSync(BINARY) && shell !== undefined;

const pids = [];

/** Adapt a real child process to the host handle shape the resident client expects.
 *
 * The probe reads the capability answer through collected.stdout.readFrom, while frames
 * are decoded from the live stream: a stand-in that offers only the stream makes the
 * probe return an empty answer, which looks exactly like a binary without the frame loop.
 */
function spawnAdapter(spec) {
    const child = spawnProcess(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    pids.push(child.pid);
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { err += chunk.toString('utf8'); });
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

test('a frame that arrives during a busy one opens a second process', { skip: !usable, timeout: 60_000 }, async () => {
    closeResidents();
    const env = { ...process.env };
    const runner = createResidentBash({ binary: BINARY, workdir: ROOT, spawn: spawnAdapter });
    let fast;
    let background;
    let elapsed = Number.POSITIVE_INFINITY;
    let stats;
    try {
        // Eight seconds, not three: the claim is "the second command did not queue behind the busy
        // one", and a wider gap keeps that claim while surviving the cold worker start that the
        // overflow instance pays under load. A queued frame would wait the whole eight.
        const slow = runner.run({ argv: [shell, '-c', 'sleep 8; echo bg-done'], env, cwd: ROOT, timeoutMs: 0 });
        await new Promise((resolve) => setTimeout(resolve, 300));
        const started = Date.now();
        fast = await runner.run({ argv: [shell, '-c', 'echo fg-during-bg'], env, cwd: ROOT, timeoutMs: 15_000 });
        elapsed = Date.now() - started;
        background = await slow;
        stats = residentStats();
    }
    finally {
        // A failed assertion must not leave a worker process holding the test runner open.
        closeResidents();
    }
    assert.equal(fast.stdout?.text?.trim(), 'fg-during-bg', 'the second command ran and answered');
    assert.match(background.stdout?.text ?? '', /bg-done/, 'the first command still ran to its end');
    assert.ok(elapsed < 6000, 'the second command waited ' + elapsed + ' ms, so it queued behind the first');
    assert.ok(pids.length >= 2, 'the burst spawned ' + pids.length + ' process(es), not one per frame');
    assert.ok(stats.peak >= 2, 'the pool recorded a peak of ' + stats.peak + ' instance(s)');
    assert.equal(stats.instances, 2, 'both instances are alive right after the burst');
    assert.equal(residentStats().instances ?? 0, 0, 'closing leaves nothing counted');
});
