import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commandSmoke, renderSmoke } from "../../lib/cli/smoke.js";

const RECORD = {
    schema: "dsh-ops/host-smoke@1",
    at: "2026-12-12T08:00:00.000Z",
    pid: 4242,
    ok: true,
    totalMs: 12,
    steps: [
        { step: "spawn", ok: true, ms: 1 },
        { step: "pipes", ok: true, ms: 0 },
        { step: "frame", ok: true, ms: 9, reply: "completed" },
        { step: "terminate", ok: true, ms: 2 },
    ],
};

/** Run the command with an explicit record file, capturing what it prints. */
function capture(env, options = {}) {
    const original = { log: console.log, error: console.error, write: process.stdout.write };
    const out = [];
    const err = [];
    console.log = (line) => out.push(String(line));
    console.error = (line) => err.push(String(line));
    process.stdout.write = (chunk) => { out.push(String(chunk)); return true; };
    const saved = {};
    for (const [key, value] of Object.entries(env)) {
        saved[key] = process.env[key];
        process.env[key] = value;
    }
    try {
        const code = commandSmoke(options);
        return { code, out: out.join("\n"), err: err.join("\n") };
    }
    finally {
        console.log = original.log;
        console.error = original.error;
        process.stdout.write = original.write;
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined)
                delete process.env[key];
            else
                process.env[key] = value;
        }
    }
}

test("a passing record renders every step and exits 0", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-cli-"));
    try {
        const file = join(dir, "host-smoke.json");
        writeFileSync(file, JSON.stringify(RECORD));
        const result = capture({ DSH_OPS_SMOKE_FILE: file });
        assert.equal(result.code, 0);
        assert.match(result.out, /result +ok: 4 steps in 12 ms/);
        assert.match(result.out, /frame +ok +9 ms \(completed\)/);
        assert.match(result.out, /written +2026-12-12T08:00:00\.000Z, pid 4242/);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("a failed record names the step and exits 1", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-cli-"));
    try {
        const file = join(dir, "host-smoke.json");
        const failed = { ...RECORD, ok: false, steps: [
            { step: "spawn", ok: true, ms: 1 },
            { step: "pipes", ok: true, ms: 0 },
            { step: "frame", ok: false, ms: 40, error: "the worker answered rejected (PATH_RESTRICTED)" },
        ] };
        writeFileSync(file, JSON.stringify(failed));
        const result = capture({ DSH_OPS_SMOKE_FILE: file });
        assert.equal(result.code, 1);
        assert.match(result.out, /result +FAILED: frame failed: the worker answered rejected/);
        assert.match(result.out, /frame +FAIL 40 ms - the worker answered rejected/);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("a missing record is not a failure, and a switched-off one is", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-cli-"));
    try {
        const file = join(dir, "host-smoke.json");
        const missing = capture({ DSH_OPS_SMOKE_FILE: file });
        assert.equal(missing.code, 0);
        assert.match(missing.out, /missing/);
        const off = capture({ DSH_OPS_SMOKE_FILE: "off" });
        assert.equal(off.code, 1);
        assert.match(off.err, /recording is switched off/);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
// The record is JSON on disk, so the schema string is no proof that the fields have the right
// shapes. A string in `steps` made the renderer throw
// "(record.steps ?? []).find is not a function" — a message about this code, not about the host.
test("a record whose steps is not a list is reported instead of crashing", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-shaped-"));
    try {
        const file = join(dir, "host-smoke.json");
        writeFileSync(file, JSON.stringify({ ...RECORD, ok: false, steps: "many" }));
        const result = capture({ DSH_OPS_SMOKE_FILE: file });
        assert.equal(result.code, 1);
        assert.match(result.out, /no step list \(string\)/, result.out);
        assert.doesNotMatch(result.out + result.err, /is not a function/);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("a passing record with a non-list steps does not invent a step count", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-shaped-"));
    try {
        const file = join(dir, "host-smoke.json");
        writeFileSync(file, JSON.stringify({ ...RECORD, ok: true, steps: "many" }));
        const result = capture({ DSH_OPS_SMOKE_FILE: file });
        assert.equal(result.code, 0);
        assert.match(result.out, /result +ok: \(no step list\) steps in 12 ms/, result.out);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("a failing entry without a step name still names what it can", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-shaped-"));
    try {
        const file = join(dir, "host-smoke.json");
        writeFileSync(file, JSON.stringify({ ...RECORD, ok: false, steps: [{ ok: false }] }));
        const result = capture({ DSH_OPS_SMOKE_FILE: file });
        assert.equal(result.code, 1);
        assert.match(result.out, /result +FAILED: a step failed: no reason recorded/, result.out);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("--json prints the file and the record", () => {
    const dir = mkdtempSync(join(tmpdir(), "dsh-ops-smoke-cli-"));
    try {
        const file = join(dir, "host-smoke.json");
        writeFileSync(file, JSON.stringify(RECORD));
        const result = capture({ DSH_OPS_SMOKE_FILE: file }, { json: true });
        assert.equal(result.code, 0);
        const parsed = JSON.parse(result.out);
        assert.equal(parsed.file, file);
        assert.equal(parsed.record.pid, 4242);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
