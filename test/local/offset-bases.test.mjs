// The tools document two different offset bases: glob/grep/diff count from 0, while
// inspect/read_table count from 1. A caller who assumes the wrong one is off by one
// page with no error at all, so each base is pinned here against the packaged worker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { WORKER_OUTPUT_BYTES } from '../../lib/execution/protocol.js';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const WORKER = path.join(ROOT, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
const SANDBOX = path.resolve(ROOT, '..', '.scratch', 'offset-bases');
const IO = path.resolve(ROOT, '..', '.scratch', 'offset-bases-io');

let sequence = 0;
function call(tool, args) {
    mkdirSync(IO, { recursive: true });
    sequence += 1;
    const request = path.join(IO, `request-${sequence}.json`);
    const answer = request + ".answer";
    writeFileSync(request, JSON.stringify({
        version: 1,
        requestId: `offset-${sequence}`,
        component: 'file',
        budget: { timeoutMs: 30000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root: SANDBOX, scope: 'offset-bases', tool, args, read_only: true, deny_roots: [], deny_credential_names: true },
    }));
    rmSync(answer, { force: true });
    const command = JSON.stringify(WORKER) + " < " + JSON.stringify(request) + " > " + JSON.stringify(answer);
    const spawned = spawnSync('bash', ['-c', command], { stdio: 'ignore' });
    assert.equal(spawned.status, 0, `the worker exited ${spawned.status}`);
    assert.ok(existsSync(answer), "the worker wrote no answer");
    return JSON.parse(readFileSync(answer, 'utf8'));
}

function fixture() {
    rmSync(SANDBOX, { recursive: true, force: true });
    mkdirSync(SANDBOX, { recursive: true });
    for (const name of ["a.txt", "b.txt", "c.txt"]) writeFileSync(path.join(SANDBOX, name), "x\n");
    writeFileSync(path.join(SANDBOX, "rows.csv"), "id,val\n1,one\n2,two\n3,three\n");
    return SANDBOX;
}

const behavioural = process.platform === 'win32' && existsSync(WORKER);

test('glob and grep count their offset from 0', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const root = fixture();
    const first = call('glob', { path: root, pattern: ['*.txt'], outputMode: 'paths', limit: 1, offset: 0 });
    const second = call('glob', { path: root, pattern: ['*.txt'], outputMode: 'paths', limit: 1, offset: 1 });
    assert.equal(path.basename(first.items[0]), 'a.txt', 'offset 0 is the first entry');
    assert.equal(path.basename(second.items[0]), 'b.txt', 'offset 1 is the second entry');
    assert.equal(first.nextOffset, 1, "nextOffset shares the 0 base");
    const grepFirst = call('grep', { path: root, pattern: '^x', glob: ['a.txt'], limit: 1, offset: 0 });
    const grepSecond = call('grep', { path: root, pattern: '^x', glob: ['a.txt'], limit: 1, offset: 1 });
    assert.equal(grepFirst.items.length, 1);
    assert.equal(grepSecond.items.length, 0, "a one-line file has nothing at offset 1");
});

test('inspect and read_table count their offset from 1', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const root = fixture();
    const inspectFirst = call('inspect_local_file', { path: path.join(root, 'rows.csv'), limit: 1, offset: 1 });
    const inspectSame = call('inspect_local_file', { path: path.join(root, 'rows.csv'), limit: 1, offset: 0 });
    assert.equal(inspectFirst.items[0].line, 1, 'offset 1 is line 1');
    assert.equal(inspectSame.items[0].line, 1, 'legacy offset 0 still reads the first unit');
    const rowOne = call('read_table', { path: path.join(root, 'rows.csv'), limit: 1, offset: 1 });
    const rowTwo = call('read_table', { path: path.join(root, 'rows.csv'), limit: 1, offset: 2 });
    assert.deepEqual(rowOne.items[0].cells, ['1', 'one'], 'offset 1 is the first data row');
    assert.deepEqual(rowTwo.items[0].cells, ['2', 'two'], 'offset 2 is the second data row');
});

test('a legacy offset of 0 resumes one line past the page, like offset 1', { skip: !behavioural && 'needs the win32 payload' }, () => {
    const root = fixture();
    const file = path.join(root, 'lines.txt');
    writeFileSync(file, 'one\ntwo\nthree\nfour\n');
    const zero = call('inspect_local_file', { path: file, limit: 2, offset: 0 });
    const one = call('inspect_local_file', { path: file, limit: 2, offset: 1 });
    assert.deepEqual(zero.items.map((item) => item.line), [1, 2], 'legacy offset 0 starts at line 1');
    assert.equal(zero.nextOffset, 3, 'and resumes at line 3 - upstream #1045');
    assert.equal(one.nextOffset, 3, 'offset 1 resumes at the same line');
});
