// Every refusal on the write path claims effectState: none. That claim is only
// worth anything if the bytes on disk agree, so each case re-reads the file.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { WORKER_OUTPUT_BYTES } from '../../lib/execution/protocol.js';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const WORKER = path.join(ROOT, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
const SANDBOX = path.resolve(ROOT, '..', '.scratch', 'write-refusals');
const IO = path.resolve(ROOT, '..', '.scratch', 'write-refusals-io');

let sequence = 0;
function call(tool, args) {
    mkdirSync(IO, { recursive: true });
    sequence += 1;
    const request = path.join(IO, `request-${sequence}.json`);
    const answer = request + ".answer";
    const envelope = {
        version: 1,
        requestId: `refusal-${sequence}`,
        component: 'file',
        budget: { timeoutMs: 30000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root: SANDBOX, scope: 'write-refusals', tool, args, read_only: false, deny_roots: [], deny_credential_names: true },
    };
    writeFileSync(request, JSON.stringify(envelope));
    rmSync(answer, { force: true });
    const command = JSON.stringify(WORKER) + " < " + JSON.stringify(request) + " > " + JSON.stringify(answer);
    const spawned = spawnSync('bash', ['-c', command], { stdio: 'ignore' });
    assert.equal(spawned.status, 0, `the worker exited ${spawned.status}`);
    assert.ok(existsSync(answer), "the worker wrote no answer");
    return JSON.parse(readFileSync(answer, 'utf8'));
}

const revisionOf = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

const behavioural = process.platform === 'win32' && existsSync(WORKER);

function fresh() {
    rmSync(SANDBOX, { recursive: true, force: true });
    mkdirSync(SANDBOX, { recursive: true });
}

test('a write without expectedRevision changes nothing', { skip: !behavioural && 'needs the win32 payload' }, () => {
    fresh();
    const file = path.join(SANDBOX, "new.txt");
    const answer = call("write_file", { path: file, content: "hello\n" });
    assert.equal(answer.status, 'error');
    assert.equal(answer.error?.code, 'INVALID_ARGUMENT');
    assert.match(answer.error?.message ?? '', /missing field `expectedRevision`/);
    assert.equal(answer.error?.effectState, 'none');
    assert.equal(existsSync(file), false, "a refused write left a file behind");
});

test('a request over the 2 MiB budget changes nothing', { skip: !behavioural && 'needs the win32 payload' }, () => {
    fresh();
    const file = path.join(SANDBOX, "big.txt");
    const answer = call("write_file", { path: file, content: "x".repeat(2 * 1024 * 1024 + 1024), expectedRevision: "absent" });
    assert.equal(answer.status, 'error');
    assert.equal(answer.error?.code, 'OUTPUT_LIMIT');
    // The message names the measured size and says the protocol framing is inside the budget.
    assert.match(answer.error?.message ?? '', /exceeds the 2 MiB byte budget: \d+ bytes including the protocol framing/);
    assert.equal(existsSync(file), false, "an oversized request left a file behind");
});

test('an oldText that is not unique is refused and the bytes stay', { skip: !behavioural && 'needs the win32 payload' }, () => {
    fresh();
    const file = path.join(SANDBOX, "dup.txt");
    writeFileSync(file, "same line\nother\nsame line\n", "utf8");
    const before = revisionOf(file);
    const answer = call("edit_file", { path: file, expectedRevision: before, edits: [{ oldText: "same line", newText: "changed" }] });
    assert.equal(answer.error?.code, 'EDIT_CONFLICT');
    assert.match(answer.error?.message ?? '', /oldText is not unique/);
    assert.equal(answer.error?.effectState, 'none');
    assert.equal(revisionOf(file), before, "the file changed after a refused edit");
});

test('a read-only file is not overwritten by replace', { skip: !behavioural && 'needs the win32 payload' }, () => {
    fresh();
    const file = path.join(SANDBOX, "ro.txt");
    writeFileSync(file, "read only content\n", "utf8");
    chmodSync(file, 0o444);
    const before = revisionOf(file);
    const answer = call("replace", { path: SANDBOX, pattern: "content", replacement: "CONTENT", glob: ["ro.txt"] });
    assert.equal(answer.error?.code, 'ACCESS_DENIED');
    assert.match(answer.error?.message ?? '', /Readonly files cannot be overwritten/);
    assert.equal(revisionOf(file), before, "a read-only file was changed");
    chmodSync(file, 0o644);
});

test('an empty oldText is refused instead of matching everywhere', { skip: !behavioural && 'needs the win32 payload' }, () => {
    fresh();
    const file = path.join(SANDBOX, "e.txt");
    writeFileSync(file, "alpha\n", "utf8");
    const before = revisionOf(file);
    const answer = call("edit_file", { path: file, expectedRevision: before, edits: [{ oldText: "", newText: "x" }] });
    assert.equal(answer.error?.code, 'INVALID_ARGUMENT');
    assert.match(answer.error?.message ?? '', /oldText must not be empty/);
    assert.equal(answer.error?.effectState, 'none');
    assert.equal(revisionOf(file), before, "the file changed after an empty-oldText refusal");
});

test('maxReplacements equal to the match count succeeds', { skip: !behavioural && 'needs the win32 payload' }, () => {
    fresh();
    const file = path.join(SANDBOX, "dup.txt");
    writeFileSync(file, "X X X\n", "utf8");
    const answer = call("replace", { path: file, pattern: "X", replacement: "Y", maxReplacements: 3 });
    assert.equal(answer.status, 'completed', JSON.stringify(answer.error ?? {}).slice(0, 200));
    assert.equal(answer.matched, 3);
    // docs/file-contracts.md:21 - `changed` counts applied literal replacements, not files.
    assert.equal(answer.changed, 3);
    assert.equal(readFileSync(file, "utf8"), "Y Y Y\n");
});

test('a diff over the request budget is refused before it is compared', { skip: !behavioural && 'needs the win32 payload' }, () => {
    fresh();
    const file = path.join(SANDBOX, "big.txt");
    writeFileSync(file, "line\n", "utf8");
    const answer = call("diff", { path: file, content: "line\n".repeat(400000) });
    assert.equal(answer.error?.code, 'OUTPUT_LIMIT');
    assert.match(answer.error?.message ?? '', /exceeds the 2 MiB byte budget: \d+ bytes including the protocol framing/);
});