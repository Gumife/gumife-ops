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
