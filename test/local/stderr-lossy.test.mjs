import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { workerSettlement } from "../../lib/execution/settlement.js";

const WINDOW = "collector window dropped";
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log("ok " + name); };
const msg = (stderr, stderrLossy, exit = 7) => workerSettlement({ exitCode: exit, stderr, stderrLossy }, false).message;

ok("an unflagged stderr keeps its exact original wording", () => {
    assert.match(msg("boom", undefined), / Worker stderr: boom$/);
    assert.equal(msg("boom", false), msg("boom", undefined));
});
ok("only a true flag adds the collector-window note", () => {
    assert.ok(msg("boom", true).includes(WINDOW));
    assert.ok(!msg("boom", undefined).includes(WINDOW));
});
ok("the window note never replaces the head/tail truncation", () => {
    const both = msg("x".repeat(2000), true);
    assert.match(both, /head kept 100/);
    assert.ok(both.includes(WINDOW));
});
ok("an empty clipped stream says both facts", () => {
    const empty = msg("", true);
    assert.ok(empty.includes("Worker stderr was empty."));
    assert.ok(empty.includes(WINDOW));
});
ok("the timeout receipt carries the same note", () => {
    assert.ok(workerSettlement({ exitCode: 124, stderr: "lag", stderrLossy: true }, false).message.includes(WINDOW));
});
ok("transport reads the stderr reader's lossy bit into its own field", () => {
    const src = readFileSync(new URL("../../lib/execution/transport.js", import.meta.url), "utf8");
    assert.match(src, /stderrLossy: Boolean\(stderr\.lossy\)/);
    assert.match(src, /lossy: Boolean\(stdout\.lossy\),/);
});
ok("the declaration exposes the optional bit", () => {
    const dts = readFileSync(new URL("../../lib/execution/transport.d.ts", import.meta.url), "utf8");
    assert.match(dts, /stderrLossy\?: boolean;/);
});

console.log("stderr-lossy: " + passed + " passed");
