// A cursor that loses or repeats a row is worse than no cursor: the caller
// believes the list is complete. This drives the packaged worker page by page and
// checks the union is exact, then changes the file under a live cursor.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { WORKER_OUTPUT_BYTES } from '../../lib/execution/protocol.js';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const WORKER = path.join(ROOT, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
const SANDBOX = path.resolve(ROOT, '..', '.scratch', 'search-pagination');
const IO = path.resolve(ROOT, '..', '.scratch', 'search-pagination-io');
const LINES = 1200;

function buildFixture() {
    rmSync(SANDBOX, { recursive: true, force: true });
    mkdirSync(SANDBOX, { recursive: true });
    writeFileSync(path.join(SANDBOX, 'many.txt'), Array.from({ length: LINES }, (_, i) => `row ${i + 1}`).join('\n') + '\n');
}

/** One page through the packaged worker; the answer file is per call so pages cannot alias. */
function call(seq, extra = {}) {
    mkdirSync(IO, { recursive: true });
    const request = path.join(IO, `request-${seq}.json`);
    const answer = `${request}.answer`;
    const envelope = {
        version: 1,
        requestId: `paging-${seq}`,
        component: 'file',
        budget: { timeoutMs: 30000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root: SANDBOX, scope: 'search-pagination', tool: 'grep', args: { path: SANDBOX, pattern: '^row ', glob: ['many.txt'], outputMode: 'content', limit: 100, ...extra }, read_only: true, deny_roots: [], deny_credential_names: true },
    };
    writeFileSync(request, JSON.stringify(envelope));
    rmSync(answer, { force: true });
    const spawned = spawnSync('bash', ['-c', `"${WORKER}" < "${request}" > "${answer}"`], { stdio: 'ignore' });
    assert.equal(spawned.status, 0, `the worker exited ${spawned.status}`);
    assert.ok(existsSync(answer), "the worker wrote no answer");
    return JSON.parse(readFileSync(answer, 'utf8'));
}

const behavioural = process.platform === 'win32' && existsSync(WORKER);

test('following the continuation visits every row exactly once, in order', { skip: !behavioural && 'needs the win32 payload' }, () => {
    buildFixture();
    const lines = [];
    let token;
    let pages = 0;
    do {
        const answer = call(pages, token ? { continuation: token } : {});
        assert.notEqual(answer.status, 'error', JSON.stringify(answer.error ?? {}).slice(0, 200));
        for (const item of answer.items ?? []) lines.push(item.line);
        token = answer.continuation;
        pages += 1;
        assert.ok(pages <= 20, `paging did not terminate after ${pages} pages`);
    } while (token);
    assert.equal(pages, LINES / 100, `expected ${LINES / 100} pages, saw ${pages}`);
    assert.equal(new Set(lines).size, LINES, "a row was visited twice or dropped");
    assert.deepEqual([...lines].sort((a, b) => a - b), Array.from({ length: LINES }, (_, i) => i + 1));
    assert.ok(lines.every((line, index) => index === 0 || line > lines[index - 1]), "pagination reordered rows");
});

test('a file that changes under a live cursor is refused, not misread', { skip: !behavioural && 'needs the win32 payload' }, () => {
    buildFixture();
    const first = call(100);
    assert.ok(first.continuation, "the first page carried no continuation");
    appendFileSync(path.join(SANDBOX, 'many.txt'), 'row 1201\n');
    const stale = call(101, { continuation: first.continuation });
    assert.equal(stale.status, 'error');
    assert.equal(stale.error?.code, 'SEARCH_STALE', JSON.stringify(stale.error).slice(0, 200));
});