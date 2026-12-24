import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SMOKE_SCHEMA, smokeFile, recordSmoke, readSmoke, runHostSmoke, mountHostSmoke } from "../../lib/execution/host-smoke.js";
import { serviceSpawner } from "../../lib/execution/service-spawner.js";

/** A stand-in for the host handle: real pipes, a done promise, and a terminate it may ignore. */
class FakeHandle extends EventEmitter {
    constructor(options = {}) {
        super();
        this.stdout = new EventEmitter();
        this.stderr = new EventEmitter();
        this.terminated = false;
        this.ignoresTerminate = options.ignoresTerminate === true;
        this.survivesKill = options.survivesKill === true;
        this.throwsOnTerminate = options.throwsOnTerminate === true;
        this.killed = 0;
        this.reply = options.reply;
        this.silent = options.silent === true;
        this.stdin = {
            write: (text) => {
                if (this.silent)
                    return;
                const frame = JSON.parse(text);
                const answer = typeof this.reply === "function" ? this.reply(frame) : this.reply;
                if (answer === undefined)
                    return;
                setTimeout(() => this.stdout.emit("data", Buffer.from(JSON.stringify(answer) + "\n")), 1);
            },
        };
        this.done = new Promise((resolve) => { this.settle = resolve; });
    }
    terminate() {
        this.terminated = true;
        if (this.throwsOnTerminate)
            throw new Error("terminate is unavailable on this handle");
        if (!this.ignoresTerminate)
            this.finish();
    }
    kill() {
        this.killed += 1;
        if (!this.survivesKill)
            this.finish();
    }
    finish() {
        this.settle?.({ exitCode: 1 });
    }
}

const COMPLETED = (frame) => ({ requestId: frame.requestId, status: "completed", data: { bytes: 2 } });

function baseOptions(spawn) {
    return {
        spawn,
        binary: "E:/fake/worker.exe",
        cwd: "E:/deepseek-workspace/dsh-ops-local",
        root: "E:/deepseek-workspace/dsh-ops-local",
        target: "E:/deepseek-workspace/dsh-ops-local/package.json",
    };
}

function stateOf(record, name) {
    return record.steps.find((entry) => entry.step === name);
}

test("a working serve endpoint passes all four steps and is terminated", async () => {
    const handle = new FakeHandle({ reply: COMPLETED });
    const record = await runHostSmoke(baseOptions(() => handle));
    assert.equal(record.ok, true);
    assert.deepEqual(record.steps.map((entry) => [entry.step, entry.ok]), [["spawn", true], ["pipes", true], ["frame", true], ["terminate", true]]);
    assert.equal(stateOf(record, "frame").reply, "completed");
    assert.equal(handle.terminated, true);
    assert.equal(record.schema, SMOKE_SCHEMA);
    // The deadline is recorded so a slow proof can be told from a failed one: the first real mount
    // spent 6.4 s inside one frame that takes 5 ms warm, against an 8 s budget that almost fired.
    assert.equal(record.deadlineMs, 30000);
});

// The bug this guards: a service method called detached loses this and throws, which the client
// used to swallow into "resident unsupported" - every tool still worked, just slowly, forever.
test("a service whose spawn reads private state fails the spawn step and names the reason", async () => {
    class Service {
        #live = new Set();
        spawn(spec) {
            this.#live.add(spec);
            return new FakeHandle({ reply: COMPLETED });
        }
    }
    const service = new Service();
    const record = await runHostSmoke(baseOptions(service.spawn));
    assert.equal(record.ok, false);
    const spawn = stateOf(record, "spawn");
    assert.equal(spawn.ok, false);
    assert.match(spawn.error, /#live/);
    assert.equal(stateOf(record, "frame"), undefined);
});

test("a spawn that throws a plain error is recorded, not propagated", async () => {
    const record = await runHostSmoke(baseOptions(() => { throw new Error("pipe stdio is not supported"); }));
    assert.equal(record.ok, false);
    assert.match(stateOf(record, "spawn").error, /pipe stdio is not supported/);
});

test("a handle without pipes fails the pipes step and names what is missing", async () => {
    const record = await runHostSmoke(baseOptions(() => ({ done: Promise.resolve(), terminate() {} })));
    assert.equal(record.ok, false);
    const pipes = stateOf(record, "pipes");
    assert.equal(pipes.ok, false);
    assert.match(pipes.error, /stdin\.write/);
    assert.match(pipes.error, /stdout\.on/);
});

test("an error reply fails the frame step with the code", async () => {
    const handle = new FakeHandle({ reply: (frame) => ({ requestId: frame.requestId, status: "rejected", error: { code: "PATH_RESTRICTED" } }) });
    const record = await runHostSmoke(baseOptions(() => handle));
    assert.equal(record.ok, false);
    const frame = stateOf(record, "frame");
    assert.equal(frame.ok, false);
    assert.match(frame.error, /rejected/);
    assert.match(frame.error, /PATH_RESTRICTED/);
    assert.equal(handle.terminated, true);
});

test("silence is a failed frame, and the process is still terminated", async () => {
    const handle = new FakeHandle({ silent: true });
    const record = await runHostSmoke({ ...baseOptions(() => handle), deadlineMs: 1200 });
    assert.equal(record.deadlineMs, 1200, 'an injected deadline is what the record reports');
    assert.equal(record.ok, false);
    assert.match(stateOf(record, "frame").error, /no reply line before the deadline/);
    assert.equal(stateOf(record, "terminate").ok, true);
});

test("a process that ignores terminate is killed, and that is recorded", async () => {
    const handle = new FakeHandle({ reply: COMPLETED, ignoresTerminate: true });
    const record = await runHostSmoke(baseOptions(() => handle));
    assert.equal(record.ok, true, JSON.stringify(record.steps));
    const terminate = stateOf(record, "terminate");
    assert.equal(terminate.ok, true);
    assert.equal(terminate.escalated, true, "the kill is the evidence the polite request was not enough");
    assert.equal(handle.killed, 1);
});

test("a process that survives the kill states how long it waited and what the budget was", async () => {
    const handle = new FakeHandle({ reply: COMPLETED, ignoresTerminate: true, survivesKill: true });
    const record = await runHostSmoke(baseOptions(() => handle));
    assert.equal(record.ok, false);
    const terminate = stateOf(record, "terminate");
    assert.equal(terminate.ok, false);
    assert.match(terminate.error, /did not settle within \d+ ms \(budget 5000 ms\), even after a kill/);
    assert.equal(terminate.escalated, true);
});

test("a terminate that throws is still a leak, so the kill runs and the record says so", async () => {
    const handle = new FakeHandle({ reply: COMPLETED, throwsOnTerminate: true });
    const record = await runHostSmoke(baseOptions(() => handle));
    const terminate = stateOf(record, "terminate");
    assert.equal(terminate.ok, true, JSON.stringify(record.steps));
    assert.equal(terminate.escalated, true, "a throwing terminate is the same leak as an ignored one");
    assert.equal(terminate.afterError, true, "the record has to say why the kill was needed");
    assert.match(terminate.error, /terminate is unavailable on this handle/);
    assert.equal(handle.killed, 1);
});

test("a reply that is not JSON fails the frame step with a slice of the line", async () => {
    const handle = new FakeHandle({ reply: undefined });
    handle.stdin.write = () => { setTimeout(() => handle.stdout.emit("data", Buffer.from("not json\n")), 1); };
    const record = await runHostSmoke(baseOptions(() => handle));
    assert.match(stateOf(record, "frame").error, /the reply is not JSON: not json/);
});

test("the record round-trips, and a missing or foreign record is named", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-"));
    try {
        const file = join(dir, "host-smoke.json");
        assert.deepEqual(readSmoke(file), { error: "missing" });
        const record = { schema: SMOKE_SCHEMA, at: "2026-12-12T00:00:00.000Z", pid: 1, ok: true, totalMs: 3, steps: [] };
        assert.equal(recordSmoke(record, file), true);
        assert.deepEqual(readSmoke(file).record, record);
        assert.match(readFileSync(file, "utf8"), /"schema": "dsh-ops\/host-smoke@1"/);
        recordSmoke({ schema: "something/else" }, file);
        assert.match(readSmoke(file).error, /schema something\/else/);
        assert.equal(recordSmoke(record, undefined), false);
        assert.deepEqual(readSmoke(undefined), { error: "recording is off" });
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("smokeFile stays off in a test process and follows the explicit override", () => {
    assert.equal(smokeFile({}, "C:/repo/test/local/host-smoke.test.mjs"), undefined);
    assert.equal(smokeFile({ NODE_TEST_CONTEXT: "child" }, "C:/repo/bin/dsh-ops.mjs"), undefined);
    assert.match(smokeFile({ NODE_TEST_CONTEXT: "child", DSH_OPS_SMOKE_FILE: "E:/tmp/smoke.json" }, ""), /smoke\.json$/);
    assert.equal(smokeFile({ NODE_TEST_CONTEXT: "child", DSH_OPS_SMOKE_FILE: "off" }, ""), undefined);
    assert.match(smokeFile({}, ""), /dsh-ops[\\/]host-smoke\.json$/);
});

/** Poll a record file until it holds what we expect, or the deadline says otherwise. */
async function waitForRecord(file, predicate, ms = 3000) {
    const until = Date.now() + ms;
    let last;
    while (Date.now() < until) {
        last = readSmoke(file);
        if (last.record !== undefined && predicate(last.record))
            return last.record;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return last;
}

// The binding rule the fast path depends on: the service is a class instance, and reading its
// method into a variable gives a function whose `this` is undefined when the host does not
// capture `this`. Keeping the binder in one place is what lets this test stand in for the client.
test("serviceSpawner keeps the service as this, and the detached method throws", async () => {
    class Service {
        #live = new Set();
        spawn(spec) {
            this.#live.add(spec);
            return spec;
        }
        get width() { return this.#live.size; }
    }
    const service = new Service();
    const bound = serviceSpawner(service);
    assert.equal(bound({ argv: ["x"] }).argv[0], "x");
    assert.equal(service.width, 1);
    const detached = service.spawn;
    assert.throws(() => detached({ argv: ["y"] }), /#live/);
});

test("a passed spawn wins over the service, so a caller can inject one", () => {
    const service = { spawn() { throw new Error("must not be called"); } };
    const mine = () => "mine";
    assert.equal(serviceSpawner(service, mine)({}), "mine");
});

test("the mount records a skip where the frame payload does not ship", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-"));
    try {
        const file = join(dir, "host-smoke.json");
        let injected = false;
        mountHostSmoke({ inject() { injected = true; } }, { platform: "linux", env: { DSH_OPS_SMOKE_FILE: file } });
        assert.equal(injected, false);
        assert.match(readSmoke(file).record.skipped, /win32 only/);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("the mount runs one real frame through the injected service and records it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-"));
    try {
        const file = join(dir, "host-smoke.json");
        const handle = new FakeHandle({ reply: COMPLETED });
        const spawns = [];
        const root = {
            inject(names, callback) {
                assert.deepEqual(names, ["subprocess"]);
                callback({ get: (name) => ({ spawn: (spec) => { spawns.push(spec); return handle; } }) });
            },
        };
        mountHostSmoke(root, { platform: "win32", env: { DSH_OPS_SMOKE_FILE: file }, spawn: (spec) => { spawns.push(spec); return handle; } });
        const record = await waitForRecord(file, (value) => value.ok === true);
        assert.equal(record.ok, true);
        assert.equal(record.steps.length, 4);
        assert.equal(spawns.length, 1);
        assert.equal(spawns[0].argv[1], "--serve");
        assert.deepEqual(spawns[0].stdio, { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("the mount proves once even if the seam calls back twice", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-"));
    try {
        const file = join(dir, "host-smoke.json");
        let spawns = 0;
        const root = {
            inject(names, callback) {
                const scope = { get: () => ({ spawn: () => { spawns += 1; return new FakeHandle({ reply: COMPLETED }); } }) };
                callback(scope);
                callback(scope);
            },
        };
        mountHostSmoke(root, { platform: "win32", env: { DSH_OPS_SMOKE_FILE: file } });
        await waitForRecord(file, (value) => value.ok === true);
        assert.equal(spawns, 1);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("the mount records a rejection when the host has no seam", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-"));
    try {
        const file = join(dir, "host-smoke.json");
        mountHostSmoke({ inject() { throw new Error("no such service"); } }, { platform: "win32", env: { DSH_OPS_SMOKE_FILE: file } });
        assert.match(readSmoke(file).record.error, /no subprocess injection: no such service/);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("an unresolvable payload is recorded instead of thrown", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-"));
    try {
        const file = join(dir, "host-smoke.json");
        const root = { inject(names, callback) { callback({ get: () => ({ spawn() {} }) }); } };
        mountHostSmoke(root, { platform: "win32", env: { DSH_OPS_SMOKE_FILE: file }, workerConfig: { binaryPath: "relative/worker.exe" } });
        assert.match(readSmoke(file).record.error, /could not be resolved: Native worker selection must be an absolute path/);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
