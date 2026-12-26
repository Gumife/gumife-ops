// A log that does not fit the in-memory budget used to be unreadable in text view at any offset.
// The windowed reader streams the file, so the cost is a scan, not the file's size in RAM.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WORKER_OUTPUT_BYTES } from '../../lib/execution/protocol.js';

// Derived from this file, never from a machine path.
const REPO_ROOT = path.resolve(new URL('../../', import.meta.url).pathname.replace(/^\//, ''));
const WORKSPACE_ROOT = path.dirname(REPO_ROOT);


const worker = new URL('../../runtime/win32-x64/dsh-ops-worker.exe', import.meta.url).pathname.replace(/^\//, '');
const root = REPO_ROOT;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'read-large-'));
const LINES = 400000;
const big = path.join(dir, 'huge.log');
{
    const handle = fs.openSync(big, 'w');
    for (let index = 0; index < LINES; index += 1)
        fs.writeSync(handle, 'line ' + (index + 1) + ' ' + 'x'.repeat(80) + '\n');
    fs.closeSync(handle);
}
const broken = path.join(dir, 'broken.log');
{
    const handle = fs.openSync(broken, 'w');
    fs.writeSync(handle, 'y'.repeat(33 * 1024 * 1024));
    fs.writeSync(handle, Buffer.from([0xff, 0xfe, 0xff]));
    fs.closeSync(handle);
}

const ask = async (file, args) => {
    const envelope = { version: 1, requestId: randomUUID(), component: 'file',
        budget: { timeoutMs: 60000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root, scope: 'large-window', tool: 'inspect_local_file', args: { path: file, ...args }, read_only: true, deny_roots: [], deny_credential_names: true } };
    const child = spawn(worker, ['--serve'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk.toString('utf8'); });
    child.stdin.write(JSON.stringify(envelope) + '\n');
    const answer = await new Promise((resolve) => {
        const timer = setTimeout(() => { child.kill(); resolve({}); }, 60000);
        child.stdout.on('data', () => {
            const line = out.split('\n').find((item) => item.trim().startsWith('{'));
            if (!line)
                return;
            try {
                const parsed = JSON.parse(line);
                if (parsed.status === undefined && parsed.error === undefined)
                    return;
                clearTimeout(timer);
                child.kill();
                resolve(parsed);
            }
            catch { /* split frame */ }
        });
    });
    return answer;
};

test('a file past the in-memory budget is readable at its first lines', async () => {
    const answer = await ask(big, { offset: 1, limit: 3 });
    assert.equal(answer.error, undefined, 'no OUTPUT_LIMIT: ' + JSON.stringify(answer.error ?? null));
    assert.equal(answer.items.length, 3);
    assert.equal(answer.items[0].line, 1);
    assert.equal(answer.lineCount, LINES, 'the total is counted while streaming');
});

test('the same file is readable in the middle, which the whole-file reader could not do', async () => {
    const answer = await ask(big, { offset: 200000, limit: 3 });
    assert.equal(answer.items[0].line, 200000);
    assert.ok(answer.items[0].text.startsWith('line 200000 '), answer.items[0].text.slice(0, 20));
});

test('the window stops at the end instead of inventing lines', async () => {
    const answer = await ask(big, { offset: LINES - 1, limit: 5 });
    assert.equal(answer.items.length, 2, 'two lines remain');
    assert.equal(answer.items[1].line, LINES);
});

test('a large file that is not UTF-8 is still refused', async () => {
    const answer = await ask(broken, { offset: 1, limit: 2 });
    assert.equal(answer.error?.code, 'ERR_INVALID_ENCODING');
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));