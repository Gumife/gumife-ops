// The adapter sits between the persistent shell and the executor. When the parent dies it has no
// exit code and no output to report, and the executor turns that into a tool result the host
// refuses -- which is how enabling persistentShell broke ops_bash in a live host.
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPersistentBash } from "../../lib/shells/persistent-bash.js";
import { deathCode } from "../../lib/shells/persistent-shell.js";
import { healthSnapshot, resetHealth } from "../../lib/execution/resident-health.js";

const BINARY = "C:/Program Files/Git/bin/bash.exe";

/** A handle whose frame never answers and whose process is already gone. */
function deadHandle() {
    const stdin = { write() { } };
    const stdout = new EventEmitter();
    const stderr = new EventEmitter();
    const done = Promise.resolve({ exitCode: 127, signal: null });
    // The real host closes the pipe when the process goes away; without that the shell waits out
    // its deadline instead of noticing a death.
    setTimeout(() => stdout.emit("end"), 1);
    return { pid: 1, stdin, stdout, stderr, done, terminate() { } };
}

test("a dead parent declines the call instead of returning a result with no exit code", async () => {
    const root = mkdtempSync(join(tmpdir(), "ops-persistent-dead-"));
    const bash = createPersistentBash({ binary: BINARY, spawn: () => deadHandle(), tempRoot: root });
    try {
        const answer = await bash.run({ argv: [BINARY, "-c", "echo hi"], cwd: root, env: {}, timeoutMs: 1000 });
        // A decline is what makes the caller fall back to the host spawn; a value without an exit
        // code is what the host refused as a tool result.
        assert.equal(answer.unsupported, "parent-died", JSON.stringify(answer));
        assert.equal(answer.exitCode, undefined);
        assert.equal(answer.stdout, undefined);
    }
    finally {
        bash.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test("a timeout still answers with a value, not a decline", async () => {
    const root = mkdtempSync(join(tmpdir(), "ops-persistent-timeout-"));
    let written = 0;
    const silent = () => {
        const stdin = { write() { written += 1; } };
        const stdout = new EventEmitter();
        const stderr = new EventEmitter();
        const done = new Promise(() => { });
        return { pid: 3, stdin, stdout, stderr, done, terminate() { } };
    };
    const bash = createPersistentBash({ binary: BINARY, spawn: silent, tempRoot: root });
    try {
        const answer = await bash.run({ argv: [BINARY, "-c", "sleep 99"], cwd: root, env: {}, timeoutMs: 120 });
        assert.equal(written > 0, true, "the frame was written before the deadline");
        assert.equal(answer.timedOut, true, JSON.stringify(answer));
        assert.equal(typeof answer.stdout?.bytesTotal, "number");
    }
    finally {
        bash.close();
        rmSync(root, { recursive: true, force: true });
    }
});

/** A handle whose process is gone and whose status the host knows, with no stdout end to race it. */
function exitedHandle(info) {
    const stdin = { write() { } };
    // Dying before the frame is written would be a different failure (the shell waits out its
    // deadline); the host loses the parent after it has taken the work.
    const done = new Promise((resolve) => setTimeout(() => resolve(info), 5));
    // Shaped like `hostSpawn`'s adapter, which is the only place the exit status survives.
    const onExit = (cb) => { done.then((status) => cb(status.exitCode, status.signal), () => cb()); };
    return { pid: 2, stdin, stdout: new EventEmitter(), stderr: new EventEmitter(), done, onExit, terminate() { } };
}

test("a dead parent names its exit code, and the refusal repeats that cause", async () => {
    const root = mkdtempSync(join(tmpdir(), "ops-persistent-cause-"));
    resetHealth();
    const bash = createPersistentBash({ binary: BINARY, spawn: () => exitedHandle({ exitCode: 137, signal: null }), tempRoot: root });
    try {
        const died = await bash.run({ argv: [BINARY, "-c", "echo hi"], cwd: root, env: {}, timeoutMs: 1000 });
        assert.equal(died.unsupported, "parent-died", JSON.stringify(died));
        assert.deepEqual(healthSnapshot().channels.bash.reasons, { "parent-died:exit-137": 1 });
        const refused = await bash.run({ argv: [BINARY, "-c", "echo hi"], cwd: root, env: {}, timeoutMs: 1000 });
        assert.equal(refused.unsupported, "parent-broken", JSON.stringify(refused));
        // The refusal repeats for the whole window; it carries the death's cause instead of
        // saying only that the channel is broken.
        assert.equal(healthSnapshot().channels.bash.lastReason, "parent-broken:exit-137");
    }
    finally {
        bash.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test("a parent killed by a signal is named by the signal, not by an exit code it never had", async () => {
    const root = mkdtempSync(join(tmpdir(), "ops-persistent-signal-"));
    resetHealth();
    const bash = createPersistentBash({ binary: BINARY, spawn: () => exitedHandle({ exitCode: null, signal: "SIGKILL" }), tempRoot: root });
    try {
        const died = await bash.run({ argv: [BINARY, "-c", "echo hi"], cwd: root, env: {}, timeoutMs: 1000 });
        assert.equal(died.unsupported, "parent-died", JSON.stringify(died));
        assert.deepEqual(healthSnapshot().channels.bash.reasons, { "parent-died:signal-SIGKILL": 1 });
    }
    finally {
        bash.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test("a death the host cannot explain says so instead of inventing a code", () => {
    assert.equal(deathCode(undefined), "no-status");
    assert.equal(deathCode({ via: "stdout-end" }), "stdout-end");
    assert.equal(deathCode({ via: "stdin-write", code: "EPIPE" }), "write-EPIPE");
    assert.equal(deathCode({ via: "exit" }), "exit-no-status");
    assert.equal(deathCode({ via: "exit", failure: "EHOSTDOWN" }), "exit-failure-EHOSTDOWN");
});

test("no death shape can write undefined or NaN into the ledger's reason", async () => {
    // The reason is the only field an operator reads back, and it is built by concatenation in
    // two places. A missing cause would render as the literal word.
    const shapes = [
        { exitCode: 1, signal: null },
        { exitCode: null, signal: "SIGKILL" },
        { exitCode: null, signal: null },
        { exitCode: undefined, signal: undefined },
    ];
    for (const [index, shape] of shapes.entries()) {
        const root = mkdtempSync(join(tmpdir(), "ops-persistent-shape-" + index + "-"));
        resetHealth();
        const bash = createPersistentBash({ binary: BINARY, spawn: () => exitedHandle(shape), tempRoot: root });
        try {
            await bash.run({ argv: [BINARY, "-c", "echo hi"], cwd: root, env: {}, timeoutMs: 1000 });
            const reasons = Object.keys(healthSnapshot().channels.bash.reasons);
            assert.equal(reasons.length, 1, JSON.stringify(reasons));
            assert.match(reasons[0], /^parent-died:[A-Za-z0-9-]+$/, "a reason must name a cause: " + reasons[0]);
            assert.equal(/undefined|NaN/.test(reasons[0]), false, reasons[0]);
        }
        finally {
            bash.close();
            rmSync(root, { recursive: true, force: true });
        }
    }
});