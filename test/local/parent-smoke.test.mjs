import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mountParentSmoke, parentSmokeFile, probeParentShell, recordParentSmoke, readParentSmoke } from '../../lib/execution/parent-smoke.js';

const CWD = mkdtempSync(path.join(os.tmpdir(), "ps-smoke-test-"));

function dyingHandle(exitCode, stderr) {
    const stdout = new EventEmitter();
    const err = new EventEmitter();
    return {
        stdin: { write() {}, end() {} },
        stdout,
        stderr: err,
        kill() {},
        done: new Promise((resolve) => {
            setTimeout(() => {
                if (stderr) err.emit("data", Buffer.from(stderr));
                stdout.emit("end");
                resolve({ exitCode, signal: null });
            }, 20);
        }),
    };
}

function answeringHandle() {
    const stdout = new EventEmitter();
    return {
        stdin: { write() { setTimeout(() => stdout.emit("data", Buffer.from("\u00010\u0002")), 5); }, end() {} },
        stdout,
        stderr: new EventEmitter(),
        kill() {},
        done: new Promise(() => {}),
    };
}

test('a parent that dies before the first frame is reported with its exit code', async () => {
    const record = await probeParentShell({
        spawn: () => dyingHandle(127, "bash: cannot start"),
        binary: "/bin/bash",
        cwd: CWD,
        aliveMs: 300,
    });
    assert.equal(record.ok, false);
    assert.equal(record.alive, false);
    assert.equal(record.exitCode, 127);
    assert.match(record.stderrHead, /cannot start/);
    assert.ok(record.steps.some((step) => step.name === "exited-before-frame"));
});

test('a parent that lives and answers a frame is proven', async () => {
    const record = await probeParentShell({
        spawn: () => answeringHandle(),
        binary: "/bin/bash",
        cwd: CWD,
        aliveMs: 50,
        frameMs: 2000,
    });
    assert.equal(record.alive, true);
    assert.equal(record.frameOk, true);
    assert.equal(record.ok, true);
});

test('a handle without pipe stdio says so instead of hanging', async () => {
    const record = await probeParentShell({
        spawn: () => ({ done: new Promise(() => {}), kill() {} }),
        binary: "/bin/bash",
        cwd: CWD,
    });
    assert.equal(record.ok, false);
    assert.match(record.error, /pipe stdio/);
});

test('a spawn that throws is a record, not a crash', async () => {
    const record = await probeParentShell({
        spawn: () => { throw new Error("no such binary"); },
        binary: "/bin/bash",
        cwd: CWD,
    });
    assert.equal(record.ok, false);
    assert.match(record.error, /no such binary/);
});

test('records honour an explicit file and stay out of the real state directory', () => {
    const file = path.join(CWD, "probe.json");
    recordParentSmoke({ ok: true }, file);
    assert.equal(readParentSmoke(file).ok, true);
    assert.equal(readParentSmoke(path.join(CWD, "missing.json")), undefined);
    assert.equal(parentSmokeFile({}, process.argv[1]), undefined);
    assert.equal(parentSmokeFile({ DSH_OPS_PARENT_SMOKE: "off" }, "x.js"), undefined);
    assert.equal(parentSmokeFile({ DSH_OPS_PARENT_SMOKE: file }, "x.js"), file);
});

test('the record lives beside the other state files, under dsh-ops', () => {
    const file = parentSmokeFile({ DSH_HOME: 'C:/fake-home' }, 'script.js');
    assert.equal(file, path.join('C:/fake-home', 'dsh-ops', 'parent-shell-smoke.json'));
});

test('the mount says why it skipped instead of writing nothing', () => {
    const record = path.join(CWD, 'skipped.json');
    const root = { inject: (deps, callback) => callback({ get: () => undefined }) };
    mountParentSmoke(root, { enabled: false, env: { DSH_OPS_PARENT_SMOKE: record } });
    assert.match(readParentSmoke(record).skipped, /persistentShell is off/);
    mountParentSmoke(root, { enabled: true, platform: 'linux', env: { DSH_OPS_PARENT_SMOKE: record } });
    assert.match(readParentSmoke(record).skipped, /Windows-only/);
});

test('the probe spawn carries the deadline the host requires', async () => {
    let seen;
    const record = await probeParentShell({
        spawn: (spec) => {
            seen = spec;
            if (!(Number.isFinite(spec.graceMs) && spec.graceMs > 0)) throw new Error("subprocess graceMs must be a positive finite number");
            const stdout = new EventEmitter();
            return { stdin: { write() { setTimeout(() => stdout.emit("data", Buffer.from("\u00010\u0002")), 5); }, end() {} }, stdout, stderr: new EventEmitter(), kill() {}, done: new Promise(() => {}) };
        },
        binary: "/bin/bash",
        cwd: CWD,
        aliveMs: 50,
        frameMs: 1000,
    });
    assert.equal(record.ok, true);
    assert.equal(seen.graceMs, 1000);
});


test('the probe spawns with pipe stdio, like the feature it proves', async () => {
    let seen;
    const record = await probeParentShell({
        spawn: (spec) => {
            seen = spec;
            if (!spec.stdio || spec.stdio.stdin !== "pipe") throw new Error("Cannot read properties of undefined (reading 'stdin')");
            const stdout = new EventEmitter();
            return { stdin: { write() { setTimeout(() => stdout.emit("data", Buffer.from("\u00010\u0002")), 5); }, end() {} }, stdout, stderr: new EventEmitter(), kill() {}, done: new Promise(() => {}) };
        },
        binary: "/bin/bash",
        cwd: CWD,
        aliveMs: 50,
        frameMs: 1000,
    });
    assert.equal(record.ok, true);
    assert.deepEqual(seen.stdio, { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
});
