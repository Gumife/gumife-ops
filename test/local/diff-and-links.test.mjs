// `diff` had no behavioural test, and link handling is a security property:
// a junction must be refused rather than traversed, and must not be walked into.
// Both are driven through the packaged worker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { WORKER_OUTPUT_BYTES } from '../../lib/execution/protocol.js';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const WORKER = path.join(ROOT, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
const SANDBOX = path.resolve(ROOT, '..', '.scratch', 'diff-and-links');
const IO = path.resolve(ROOT, '..', '.scratch', 'diff-and-links-io');

let sequence = 0;
function call(tool, args, options = {}) {
    mkdirSync(IO, { recursive: true });
    sequence += 1;
    const request = path.join(IO, `request-${sequence}.json`);
    const answer = request + ".answer";
    const envelope = {
        version: 1,
        requestId: `probe-${sequence}`,
        component: 'file',
        budget: { timeoutMs: 30000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root: SANDBOX, scope: 'diff-and-links', tool, args, read_only: options.write !== true, deny_roots: [], deny_credential_names: true },
    };
    writeFileSync(request, JSON.stringify(envelope));
    rmSync(answer, { force: true });
    const command = JSON.stringify(WORKER) + " < " + JSON.stringify(request) + " > " + JSON.stringify(answer);
    const spawned = spawnSync('bash', ['-c', command], { stdio: 'ignore' });
    assert.equal(spawned.status, 0, `the worker exited ${spawned.status}`);
    assert.ok(existsSync(answer), "the worker wrote no answer");
    return JSON.parse(readFileSync(answer, 'utf8'));
}

const behavioural = process.platform === 'win32' && existsSync(WORKER);

function fixture() {
    rmSync(SANDBOX, { recursive: true, force: true });
    mkdirSync(SANDBOX, { recursive: true });
    const body = Array.from({ length: 10 }, (_, index) => `line ${index + 1}`).join("\n") + "\n";
    const file = path.join(SANDBOX, "f.txt");
    writeFileSync(file, body, "utf8");
    return { file, body };
}

test('a diff reports one trimmed hunk with both sides of the change', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const { file, body } = fixture();
    const answer = call("diff", { path: file, content: body.replace("line 5", "line FIVE") });
    assert.equal(answer.status, 'completed', JSON.stringify(answer.error ?? {}).slice(0, 200));
    assert.deepEqual(answer.items.map((item) => [item.kind, item.line, item.text]), [
        ["remove", 5, "line 5\n"],
        ["add", 5, "line FIVE\n"],
    ]);
    assert.deepEqual(answer.hunk, { added: 1, removed: 1, startLine: 5 });
    assert.equal(answer.total, 2);
    assert.notEqual(answer.before.revision, answer.after.revision);
    assert.equal(answer.complete, true);
});

test('identical content reports an empty hunk, not a change', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const { file, body } = fixture();
    const answer = call("diff", { path: file, content: body });
    assert.deepEqual(answer.items, []);
    assert.equal(answer.total, 0);
    assert.deepEqual(answer.hunk, { added: 0, removed: 0, startLine: 11 });
    assert.equal(answer.before.revision, answer.after.revision);
});

test('the hunk pages by item, and the pages cover it exactly once', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const { file, body } = fixture();
    const changed = body.replace("line 5", "line FIVE");
    // The parameter says "Nonnegative integer (0-based)": the first item is offset 0,
    // unlike inspect/read_table whose offsets are 1-based lines. Pin the base here so a
    // future switch cannot quietly return the second item to a caller who asked for the first.
    const first = call("diff", { path: file, content: changed, offset: 0, limit: 1 });
    const second = call("diff", { path: file, content: changed, offset: 1, limit: 1 });
    const past = call("diff", { path: file, content: changed, offset: 2, limit: 1 });
    assert.equal(first.items.length, 1);
    assert.equal(first.items[0].kind, "remove");
    assert.equal(first.nextOffset, 1);
    assert.equal(first.complete, false);
    assert.equal(second.items.length, 1);
    assert.equal(second.items[0].kind, "add");
    assert.equal(second.complete, true);
    assert.deepEqual(past.items, []);
    assert.equal(past.complete, true);
});

test('a junction is refused, and never walked into', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const { file } = fixture();
    const target = path.join(SANDBOX, "real-dir");
    mkdirSync(target);
    writeFileSync(path.join(target, "inner.txt"), "inside\n", "utf8");
    const link = path.join(SANDBOX, "link-dir");
    const made = spawnSync('cmd', ['/C', 'mklink', '/J', link, target], { stdio: 'ignore' });
    if (made.status !== 0) {
        console.log("skip: this process cannot create a junction here");
        return;
    }
    const stat = call("stat", { path: link });
    assert.equal(stat.error?.code, 'PATH_RESTRICTED', JSON.stringify(stat.error ?? {}).slice(0, 200));
    const through = call("inspect_local_file", { path: path.join(link, "inner.txt") });
    assert.equal(through.error?.code, 'PATH_RESTRICTED');
    const listed = call("glob", { path: SANDBOX, pattern: ["**"], kind: "all" });
    const entries = (listed.items ?? []).map((entry) => path.relative(SANDBOX, entry).split(path.sep).join("/"));
    assert.ok(entries.includes("f.txt"), entries.join(","));
    assert.ok(entries.includes("real-dir/inner.txt"), entries.join(","));
    assert.equal(entries.filter((entry) => entry.endsWith("inner.txt")).length, 1, "the junction made a second copy visible");
    assert.ok(!entries.some((entry) => entry.startsWith("link-dir")), entries.join(","));
    rmSync(file, { force: true });
});

test('removal refuses a directory and a junction, and deletes neither', { skip: !behavioural && 'needs the win32 payload' }, () => {
    fixture();
    const target = path.join(SANDBOX, "real-dir");
    mkdirSync(target);
    writeFileSync(path.join(target, "inner.txt"), "inside\n", "utf8");
    const link = path.join(SANDBOX, "link-dir");
    const made = spawnSync('cmd', ['/C', 'mklink', '/J', link, target], { stdio: 'ignore' });
    if (made.status !== 0) {
        console.log("skip: this process cannot create a junction here");
        return;
    }
    const asDirectory = call("remove", { path: target, expectedRevision: "0".repeat(64) }, { write: true });
    assert.equal(asDirectory.error?.code, 'IS_DIRECTORY', JSON.stringify(asDirectory.error ?? {}).slice(0, 200));
    const asLink = call("remove", { path: link, expectedRevision: "0".repeat(64) }, { write: true });
    assert.equal(asLink.error?.code, 'PATH_RESTRICTED', JSON.stringify(asLink.error ?? {}).slice(0, 200));
    assert.equal(existsSync(path.join(target, "inner.txt")), true, "a refused removal still deleted content");
});