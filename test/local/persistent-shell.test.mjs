import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createPersistentShell } from '../../lib/shells/persistent-shell.js';

// Derived from this file, never from a machine path.
const REPO_ROOT = path.resolve(new URL('../../', import.meta.url).pathname.replace(/^\//, ''));
const WORKSPACE_ROOT = path.dirname(REPO_ROOT);


/** The Node child_process adapter the module documents: the tests own their copy. */
function nodeSpawn({ spawn: spawnProcess }) {
    return (spec) => {
        const child = spawnProcess(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, env: spec.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
        return { stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, kill: () => child.kill(), onExit: (cb) => child.on('exit', cb) };
    };
}

const CANDIDATES = [process.env.DSH_OPS_TEST_BASH, 'C:/Program Files/Git/bin/bash.exe', '/bin/bash', '/usr/bin/bash'];
const BASH = CANDIDATES.find((candidate) => candidate && existsSync(candidate));
const TEMP_ROOT = WORKSPACE_ROOT + '/.scratch/ps-temp';
const skip = BASH === undefined ? 'no bash on this machine' : false;
mkdirSync(TEMP_ROOT, { recursive: true });

function shell(extra = {}) {
    return createPersistentShell({ binary: BASH, spawn: nodeSpawn({ spawn }), tempRoot: TEMP_ROOT, ...extra });
}

test('stdout, stderr and the exit code come back separately', { skip }, async () => {
    const subject = shell();
    try {
        const answer = await subject.run({ command: 'echo out; echo err 1>&2; exit 7', cwd: TEMP_ROOT, env: {} });
        assert.equal(answer.exitCode, 7);
        assert.equal(answer.stdout.text.trim(), 'out');
        assert.equal(answer.stderr.text.trim(), 'err');
        assert.equal(answer.stdout.truncated, false);
    } finally { subject.close(); }
});

test('a call that changes cwd or exports cannot leak into the next call', { skip }, async () => {
    const subject = shell();
    try {
        const first = await subject.run({ command: 'cd / && pwd; export LEAK=1; echo marked', cwd: TEMP_ROOT, env: {} });
        assert.equal(first.exitCode, 0);
        const second = await subject.run({ command: 'pwd; echo LEAK=$LEAK', cwd: WORKSPACE_ROOT, env: {} });
        assert.equal(second.exitCode, 0);
        const lines = second.stdout.text.trim().split(/\r?\n/);
        const norm = (value) => value.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();
        assert.ok(norm(lines[0]).endsWith(path.basename(WORKSPACE_ROOT)), 'the command did not run in the cwd it was given: ' + lines[0]);
        assert.equal(lines[1], 'LEAK=', 'an export leaked from the previous call');
    } finally { subject.close(); }
});

test('the environment it is given is the environment the command sees', { skip }, async () => {
    const subject = shell();
    try {
        const answer = await subject.run({ command: 'echo $DSH_PROBE; echo $PATH | head -c 12', cwd: TEMP_ROOT, env: { DSH_PROBE: 'a b"c', PATH: '/usr/bin:/bin' } });
        const lines = answer.stdout.text.trim().split(/\r?\n/);
        assert.equal(lines[0], 'a b"c');
        assert.equal(lines[1], '/usr/bin:/bi');
        const next = await subject.run({ command: 'echo ${DSH_PROBE:-unset}', cwd: TEMP_ROOT, env: {} });
        assert.equal(next.stdout.text.trim(), 'unset', 'a per-call variable leaked into the next call');
    } finally { subject.close(); }
});

test('a command that reads stdin gets an empty one, not the protocol channel', { skip }, async () => {
    const subject = shell();
    try {
        const answer = await subject.run({ command: 'cat', cwd: TEMP_ROOT, env: {}, timeoutMs: 5000 });
        assert.equal(answer.exitCode, 0);
        assert.equal(answer.stdout.text, '');
        const after = await subject.run({ command: 'echo alive', cwd: TEMP_ROOT, env: {} });
        assert.equal(after.stdout.text.trim(), 'alive');
    } finally { subject.close(); }
});

test('a timeout retires the parent and the next call still works', { skip }, async () => {
    const subject = shell();
    try {
        const slow = await subject.run({ command: 'sleep 5', cwd: TEMP_ROOT, env: {}, timeoutMs: 300 });
        assert.equal(slow.timedOut, true);
        assert.equal(slow.exitCode, null);
        const next = await subject.run({ command: 'echo after-timeout', cwd: TEMP_ROOT, env: {} });
        assert.equal(next.stdout.text.trim(), 'after-timeout');
        assert.equal(subject.stats().timeouts, 1);
        assert.ok(subject.stats().spawns >= 2, 'the timeout must have caused a fresh parent');
    } finally { subject.close(); }
});

test('an aborted call is reported as cancelled and leaves a usable pool', { skip }, async () => {
    const subject = shell();
    const controller = new AbortController();
    try {
        const pending = subject.run({ command: 'sleep 5', cwd: TEMP_ROOT, env: {}, signal: controller.signal });
        setTimeout(() => controller.abort(), 150);
        const answer = await pending;
        assert.equal(answer.cancelled, true);
        const next = await subject.run({ command: 'echo after-cancel', cwd: TEMP_ROOT, env: {} });
        assert.equal(next.stdout.text.trim(), 'after-cancel');
        assert.equal(subject.stats().cancels, 1);
    } finally { subject.close(); }
});

test('a command that kills the parent is detected and the next call rebuilds', { skip }, async () => {
    const subject = shell();
    try {
        const answer = await subject.run({ command: 'kill -TERM $$', cwd: TEMP_ROOT, env: {}, timeoutMs: 5000 });
        assert.equal(answer.died, true);
        assert.equal(subject.stats().deaths >= 1, true);
        const next = await subject.run({ command: 'echo rebuilt', cwd: TEMP_ROOT, env: {} });
        assert.equal(next.stdout.text.trim(), 'rebuilt');
    } finally { subject.close(); }
});

test('with the pool busy the caller is told so instead of queueing', { skip }, async () => {
    const subject = shell({ maxInstances: 1 });
    try {
        const slow = subject.run({ command: 'sleep 0.4; echo slow', cwd: TEMP_ROOT, env: {} });
        await new Promise((resolve) => setTimeout(resolve, 80));
        const second = await subject.run({ command: 'echo fast', cwd: TEMP_ROOT, env: {} });
        assert.equal(second.busy, true);
        const first = await slow;
        assert.equal(first.stdout.text.trim(), 'slow');
    } finally { subject.close(); }
});

test('output beyond the cap is marked truncated, not silently cut', { skip }, async () => {
    const subject = shell({ maxOutputBytes: 16 });
    try {
        const answer = await subject.run({ command: 'printf "%0.sx" $(seq 1 200)', cwd: TEMP_ROOT, env: {} });
        assert.equal(answer.stdout.truncated, true);
        assert.equal(answer.stdout.bytesTotal, 200);
        assert.equal(answer.stdout.text.length, 16);
    } finally { subject.close(); }
});

test('one parent serves many calls', { skip }, async () => {
    const subject = shell();
    try {
        for (let index = 0; index < 5; index += 1) {
            const answer = await subject.run({ command: 'echo ' + index, cwd: TEMP_ROOT, env: {} });
            assert.equal(answer.stdout.text.trim(), String(index));
        }
        assert.equal(subject.stats().spawns, 1);
        assert.equal(subject.stats().frames, 5);
    } finally { subject.close(); }
});
