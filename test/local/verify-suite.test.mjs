// The delivery gate runs this script at the end of every turn, so both halves matter: an unchanged
// tree must skip cheaply, and a changed or failing tree must never look green.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bashCandidateDir, main, treeKey } from "../../scripts/verify-suite.mjs";

function fixture() {
    const root = mkdtempSync(join(tmpdir(), "ops-verify-suite-"));
    mkdirSync(join(root, "lib"), { recursive: true });
    mkdirSync(join(root, "test"), { recursive: true });
    writeFileSync(join(root, "lib", "a.js"), "export const a = 1;\n");
    return { root, stampFile: join(root, "gate", "stamp.json") };
}

/** Run main quietly: the script prints a line per decision, and a test prints its own failures. */
function quietly(fn) {
    const original = console.log;
    console.log = () => { };
    try {
        return fn();
    }
    finally {
        console.log = original;
    }
}

const passing = (calls, name) => ({ name, run: () => { calls.push(name); return 0; } });
const failing = (calls, name) => ({ name, run: () => { calls.push(name); return 1; } });

test("the tree key follows content, additions and removals", () => {
    const { root } = fixture();
    try {
        const first = treeKey(root).key;
        assert.equal(treeKey(root).key, first, "the same tree gives the same key");
        writeFileSync(join(root, "lib", "a.js"), "export const a = 2;\n");
        // The edit keeps the byte length, so the key can only move on the timestamp. Pin it
        // forward instead of trusting the clock: two writes inside one tick would otherwise
        // look like an untouched file, which is exactly how this failed on a fast runner.
        const later = new Date(Date.now() + 2000);
        utimesSync(join(root, "lib", "a.js"), later, later);
        const edited = treeKey(root).key;
        assert.notEqual(edited, first, "an edit changes the key");
        writeFileSync(join(root, "lib", "b.js"), "export const b = 1;\n");
        const added = treeKey(root).key;
        assert.notEqual(added, edited, "a new file changes the key");
        rmSync(join(root, "lib", "b.js"));
        assert.equal(treeKey(root).key, edited, "removing it restores the earlier key");
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test("an unchanged tree skips both gates", () => {
    const { root, stampFile } = fixture();
    try {
        const calls = [];
        const first = quietly(() => main([], { root, stampFile, gates: [passing(calls, "suite"), passing(calls, "release")] }));
        assert.equal(first, 0);
        assert.deepEqual(calls, ["suite", "release"], "the first run has no stamp, so it runs both");
        const again = [];
        const second = quietly(() => main([], { root, stampFile, gates: [passing(again, "suite"), passing(again, "release")] }));
        assert.equal(second, 0);
        assert.deepEqual(again, [], "a matching stamp must not run a gate");
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test("--force runs the gates even when the stamp matches", () => {
    const { root, stampFile } = fixture();
    try {
        const calls = [];
        quietly(() => main([], { root, stampFile, gates: [passing(calls, "suite"), passing(calls, "release")] }));
        const forced = [];
        const code = quietly(() => main(["--force"], { root, stampFile, gates: [passing(forced, "suite"), passing(forced, "release")] }));
        assert.equal(code, 0);
        assert.deepEqual(forced, ["suite", "release"]);
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test("a failing gate exits 1 and leaves the stamp alone", () => {
    const { root, stampFile } = fixture();
    try {
        const calls = [];
        quietly(() => main([], { root, stampFile, gates: [passing(calls, "suite"), passing(calls, "release")] }));
        const good = JSON.parse(readFileSync(stampFile, "utf8")).key;
        writeFileSync(join(root, "lib", "a.js"), "export const a = 3;\n");
        const failingRun = [];
        const code = quietly(() => main([], { root, stampFile, gates: [failing(failingRun, "suite"), passing(failingRun, "release")] }));
        assert.equal(code, 1);
        assert.deepEqual(failingRun, ["suite"], "the release gate must not run after a failed suite");
        assert.equal(JSON.parse(readFileSync(stampFile, "utf8")).key, good, "a failed run keeps the previous stamp");
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
});

// The delivery gate always runs with --quiet, and its failure tail is the only thing an operator
// sees. That path used to reference a variable the refactor had removed, so a failing gate became a
// stack trace instead of "the suite gate failed" plus the last lines of output.
test('a failing gate under --quiet reports instead of throwing', () => {
    const { root, stampFile } = fixture();
    const errors = [];
    const lines = [];
    const originalError = console.error;
    const originalLog = console.log;
    console.error = (line) => errors.push(String(line));
    console.log = (line) => lines.push(String(line));
    try {
        const spawnsAndFails = { name: "suite", argv: () => ["-e", "process.exit(3)"] };
        const code = main(["--quiet"], { root, stampFile, gates: [spawnsAndFails, passing([], "release")] });
        assert.equal(code, 1);
        assert.equal(errors.some((line) => /suite gate failed \(exit 3\)/.test(line)), true, errors.join(" | "));
        assert.equal(errors.some((line) => /ReferenceError/.test(line)), false);
        assert.equal(lines.some((line) => /no stamp yet/.test(line)), true);
    }
    finally {
        console.error = originalError;
        console.log = originalLog;
        rmSync(root, { recursive: true, force: true });
    }
});

// DSH_OPS_TEST_BASH is a bash.exe path everywhere else it is read (lib/shells/pinned.js asks for a
// verified bin/bash.exe, the persistent-shell tests spawn it), but the suite needs a directory on
// PATH. A value shaped like an executable used to fail the directory test and skip the prepend in
// silence; accepting both shapes is what keeps one variable from meaning two things.
test('a bash candidate may name the bin directory or bash.exe itself', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-bash-candidate-'));
    writeFileSync(join(dir, 'bash.exe'), '');
    assert.equal(bashCandidateDir(dir), dir);
    assert.equal(bashCandidateDir(join(dir, 'bash.exe')), dir);
    assert.equal(bashCandidateDir(join(dir, 'other.exe')), undefined);
    assert.equal(bashCandidateDir(''), undefined);
    assert.equal(bashCandidateDir(undefined), undefined);
    rmSync(dir, { recursive: true, force: true });
});
