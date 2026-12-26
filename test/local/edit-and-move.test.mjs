// edit_file and move were only covered through golden surfaces (rendering). These
// cases assert the bytes: two edits land together, an overlap applies neither, a
// dry run writes nothing, and a move with a stale revision moves nothing.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { WORKER_OUTPUT_BYTES } from '../../lib/execution/protocol.js';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const WORKER = path.join(ROOT, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
const SANDBOX = path.resolve(ROOT, '..', '.scratch', 'edit-and-move');
const IO = path.resolve(ROOT, '..', '.scratch', 'edit-and-move-io');

let sequence = 0;
function call(tool, args) {
    mkdirSync(IO, { recursive: true });
    sequence += 1;
    const request = path.join(IO, `request-${sequence}.json`);
    const answer = request + ".answer";
    writeFileSync(request, JSON.stringify({
        version: 1,
        requestId: `edit-${sequence}`,
        component: 'file',
        budget: { timeoutMs: 30000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root: SANDBOX, scope: 'edit-and-move', tool, args, read_only: false, deny_roots: [], deny_credential_names: true },
    }));
    rmSync(answer, { force: true });
    const command = JSON.stringify(WORKER) + " < " + JSON.stringify(request) + " > " + JSON.stringify(answer);
    const spawned = spawnSync('bash', ['-c', command], { stdio: 'ignore' });
    assert.equal(spawned.status, 0, `the worker exited ${spawned.status}`);
    assert.ok(existsSync(answer), "the worker wrote no answer");
    return JSON.parse(readFileSync(answer, 'utf8'));
}

const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');
const behavioural = process.platform === 'win32' && existsSync(WORKER);

function fixture(text = "alpha\nbeta\ngamma\ndelta\n") {
    rmSync(SANDBOX, { recursive: true, force: true });
    mkdirSync(SANDBOX, { recursive: true });
    const file = path.join(SANDBOX, "doc.txt");
    writeFileSync(file, text, "utf8");
    return { file, revision: sha(Buffer.from(text)) };
}

test('two non-overlapping edits land in one atomic write', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const { file, revision } = fixture();
    const answer = call("edit_file", { path: file, expectedRevision: revision, edits: [
        { oldText: "alpha", newText: "ALPHA" },
        { oldText: "delta", newText: "DELTA" },
    ] });
    assert.equal(answer.status, 'completed', JSON.stringify(answer.error ?? {}).slice(0, 200));
    assert.equal(readFileSync(file, "utf8"), "ALPHA\nbeta\ngamma\nDELTA\n");
});

test('overlapping edits apply neither', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const { file, revision } = fixture();
    const answer = call("edit_file", { path: file, expectedRevision: revision, edits: [
        { oldText: "beta", newText: "B" },
        { oldText: "eta", newText: "ETA" },
    ] });
    assert.equal(answer.error?.code, 'EDIT_CONFLICT');
    assert.match(answer.error?.message ?? '', /Edits overlap in the original file; no edits applied/);
    assert.equal(sha(readFileSync(file)), revision, 'an overlapping plan changed the file');
});

test('a dry run writes nothing and names the revision it would produce', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const { file, revision } = fixture();
    const answer = call("edit_file", { path: file, expectedRevision: revision, dryRun: true, edits: [{ oldText: "beta", newText: "BETA" }] });
    assert.equal(answer.status, "completed");
    assert.equal(answer.dryRun, true);
    assert.equal(answer.changed, 0);
    assert.equal(sha(readFileSync(file)), revision, 'a dry run changed the file');
    const item = (answer.items ?? [])[0] ?? {};
    assert.equal(item.revisionBefore, revision);
    assert.notEqual(answer.revision, revision, "the preview should name the revision it would produce");
});

test('a move with a stale revision moves nothing', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const { file, revision } = fixture();
    const moved = path.join(SANDBOX, "moved.txt");
    const answer = call("move", { path: file, to: moved, expectedRevision: "0".repeat(64) });
    assert.equal(answer.error?.code, 'REVISION_CONFLICT');
    assert.equal(existsSync(file), true, "the source disappeared after a refused move");
    assert.equal(existsSync(moved), false, "the destination appeared after a refused move");
    const good = call("move", { path: file, to: moved, expectedRevision: revision });
    assert.equal(good.status, "completed", JSON.stringify(good.error ?? {}).slice(0, 200));
    assert.equal(existsSync(file), false);
    assert.equal(existsSync(moved), true);
});