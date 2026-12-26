import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import { createPersistentBash } from '../../lib/shells/persistent-bash.js';
import { healthSnapshot, resetHealth } from '../../lib/execution/resident-health.js';
import path from 'node:path';

let roots = 0;
/** Each test gets its own pool key: the module caches one pool per (binary, tempRoot). */
function tempRoot() {
    roots += 1;
    const root = WORKSPACE_ROOT + '/.scratch/ps-adapter-' + process.pid + '-' + roots;
    mkdirSync(root, { recursive: true });
    return root;
}

/** A fake host handle whose stdout replays the marker the module looks for. */
function fakeHandle({ unsupported = false, onWrite } = {}) {
    const stdout = new EventEmitter();
    const stdin = { write: (text) => { onWrite?.(text, stdout); } };
    return {
        stdin,
        stdout: unsupported ? undefined : stdout,
        stderr: new EventEmitter(),
        kill() {},
        // A live parent never resolves: resolution here means the process exited.
        done: new Promise(() => {}),
    };
}

test('a bash -c seed runs through the pool and reports the command exit code', async () => {
    const seen = [];
    const subprocess = {
        spawn: () => fakeHandle({ onWrite: (text, stdout) => {
            seen.push(text);
            const out = /'([^']*\/out)'/.exec(text)?.[1];
            const err = /'([^']*\/err)'/.exec(text)?.[1];
            if (out) writeFileSyncSafe(out, 'hello');
            if (err) writeFileSyncSafe(err, '');
            setTimeout(() => stdout.emit('data', Buffer.from('\u00010\u0002')), 5);
        } }),
    };
    const root = tempRoot();
    const subject = createPersistentBash({ subprocess, binary: '/bin/bash', tempRoot: root });
    try {
        const answer = await subject.run({ argv: ['/bin/bash', '-c', 'echo hello'], cwd: root, env: {}, timeoutMs: 5000 });
        assert.equal(answer.exitCode, 0);
        assert.equal(answer.stdout.text, 'hello');
        assert.equal(seen.length, 1);
        assert.match(seen[0], /echo hello/);
    } finally { subject.close(); }
});

test('a script-file seed is declined so the caller falls back', async () => {
    const root = tempRoot();
    const subject = createPersistentBash({ subprocess: { spawn: () => fakeHandle() }, binary: '/bin/bash', tempRoot: root });
    const answer = await subject.run({ argv: ['/bin/bash', '/tmp/x.sh'], cwd: root, env: {} });
    assert.equal(answer.unsupported, 'script-mode');
});

test('a host handle without pipe stdio is declined instead of crashing', async () => {
    const root = tempRoot();
    const subject = createPersistentBash({ subprocess: { spawn: () => fakeHandle({ unsupported: true }) }, binary: '/bin/bash', tempRoot: root });
    const answer = await subject.run({ argv: ['/bin/bash', '-c', 'echo hi'], cwd: root, env: {} });
    assert.equal(answer.unsupported, 'PERSISTENT_UNSUPPORTED');
});

test('a full pool answers busy so the caller can use the one-shot path', async () => {
    const subprocess = { spawn: () => fakeHandle({ onWrite: (text, stdout) => setTimeout(() => stdout.emit('data', Buffer.from('\u00010\u0002')), 300) }) };
    const root = tempRoot();
    const subject = createPersistentBash({ subprocess, binary: '/bin/bash', tempRoot: root, maxInstances: 1 });
    try {
        const first = subject.run({ argv: ['/bin/bash', '-c', 'sleep'], cwd: root, env: {} });
        await new Promise((resolve) => setTimeout(resolve, 50));
        const second = await subject.run({ argv: ['/bin/bash', '-c', 'echo x'], cwd: root, env: {} });
        assert.equal(second.unsupported, 'busy');
        await first;
    } finally { subject.close(); }
});

// Late import keeps the helper above readable.
import { writeFileSync as writeFileSyncNode } from 'node:fs';

// Derived from this file, never from a machine path.
const REPO_ROOT = path.resolve(new URL('../../', import.meta.url).pathname.replace(/^\//, ''));
const WORKSPACE_ROOT = path.dirname(REPO_ROOT);

function writeFileSyncSafe(file, text) { writeFileSyncNode(file, text); }

function deadParentHandle() {
    return {
        stdin: { write() {} },
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        kill() {},
        done: Promise.resolve({ exitCode: 1, signal: null }),
    };
}

test('a dead parent is declined once, then remembered instead of retried', async () => {
    let spawns = 0;
    const root = tempRoot();
    const subject = createPersistentBash({
        subprocess: { spawn: () => { spawns += 1; return deadParentHandle(); } },
        binary: "/bin/bash", tempRoot: root,
    });
    const first = await subject.run({ argv: ["/bin/bash", "-c", "echo hi"], cwd: root, env: {}, timeoutMs: 1000 });
    assert.equal(first.unsupported, "parent-died");
    const second = await subject.run({ argv: ["/bin/bash", "-c", "echo hi"], cwd: root, env: {} });
    assert.equal(second.unsupported, "parent-broken");
    assert.equal(spawns, 1);
    subject.close();
});

test('the dead-parent memory decays so a later call may try again', async () => {
    let spawns = 0;
    const root = tempRoot();
    const subject = createPersistentBash({
        subprocess: { spawn: () => { spawns += 1; return deadParentHandle(); } },
        binary: "/bin/bash", tempRoot: root, brokenTtlMs: 20,
    });
    await subject.run({ argv: ["/bin/bash", "-c", "echo hi"], cwd: root, env: {}, timeoutMs: 1000 });
    await new Promise((resolve) => setTimeout(resolve, 40));
    const third = await subject.run({ argv: ["/bin/bash", "-c", "echo hi"], cwd: root, env: {}, timeoutMs: 1000 });
    assert.equal(third.unsupported, "parent-died");
    assert.equal(spawns, 2);
    subject.close();
});

/** The host validates every spawn spec; a parent spawn without a deadline never starts. */
function strictHostSubprocess(onSpawn) {
    return {
        spawn(spec) {
            if (!(Number.isFinite(spec.graceMs) && spec.graceMs > 0)) {
                throw new Error("subprocess graceMs must be a positive finite number no greater than 2147483647");
            }
            onSpawn?.(spec);
            const stdout = new EventEmitter();
            return {
                stdin: { write() { setTimeout(() => stdout.emit("data", Buffer.from("\u00010\u0002")), 5); } },
                stdout,
                stderr: new EventEmitter(),
                kill() {},
                done: new Promise(() => {}),
            };
        },
    };
}

test('the parent spawn carries the deadline the host requires', async () => {
    let seen;
    const root = tempRoot();
    const subject = createPersistentBash({ subprocess: strictHostSubprocess((spec) => { seen = spec; }), binary: "/bin/bash", tempRoot: root });
    const answer = await subject.run({ argv: ["/bin/bash", "-c", "echo hi"], cwd: root, env: {}, timeoutMs: 1000 });
    assert.equal(answer.exitCode, 0);
    assert.equal(seen.graceMs, 1000);
    subject.close();
});


test('a served parent frame reaches the health snapshot', async () => {
    const { mkdtempSync, readFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const health = await import('../../lib/execution/resident-health.js');
    const home = mkdtempSync(join(tmpdir(), "ps-adapter-health-"));
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = join(home, 'health.json');
    try {
        health.resetHealth();
        const root = tempRoot();
        const subprocess = { spawn: () => fakeHandle({ onWrite: (text, stdout) => {
            const out = /'([^']*\/out)'/.exec(text)?.[1];
            const err = /'([^']*\/err)'/.exec(text)?.[1];
            if (out) writeFileSyncSafe(out, 'ok');
            if (err) writeFileSyncSafe(err, '');
            setTimeout(() => stdout.emit('data', Buffer.from('\u00010\u0002')), 5);
        } }) };
        const subject = createPersistentBash({ subprocess, binary: '/bin/bash', tempRoot: root });
        await subject.run({ argv: ['/bin/bash', '-c', 'echo hi'], cwd: root, env: {}, timeoutMs: 1000 });
        const written = JSON.parse(readFileSync(process.env.DSH_OPS_RESIDENT_HEALTH, 'utf8'));
        assert.equal(written.channels.bash.path, 'parent');
        assert.equal(written.channels.bash.frames, 1);
        subject.close();
    }
    finally {
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        health.resetHealth();
    }
});

test('the host exit status survives the adapter and names the death', async () => {
    // `fakeHandle` registers no `onExit`, so it can only die through stdout end - not the path
    // this host uses. This case goes through `hostSpawn`, where the status used to be dropped.
    const subprocess = {
        spawn: () => ({
            stdin: { write() {} },
            stdout: new EventEmitter(),
            stderr: new EventEmitter(),
            kill() {},
            done: new Promise((resolve) => setTimeout(() => resolve({ exitCode: 137, signal: null }), 5)),
        }),
    };
    const root = tempRoot();
    resetHealth();
    const subject = createPersistentBash({ subprocess, binary: '/bin/bash', tempRoot: root });
    try {
        const answer = await subject.run({ argv: ['/bin/bash', '-c', 'echo hi'], cwd: root, env: {}, timeoutMs: 1000 });
        assert.equal(answer.unsupported, 'parent-died', JSON.stringify(answer));
        assert.deepEqual(healthSnapshot().channels.bash.reasons, { 'parent-died:exit-137': 1 });
    }
    finally { subject.close(); }
});