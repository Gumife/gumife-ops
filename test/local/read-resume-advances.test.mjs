// A read that is cut by the output budget must still tell the caller where to continue. When no
// reference backs the inline head, the resume position used to be rewritten to the window start:
// every read returned the same page, and following nextOffset looped forever.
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'read-resume-'));
const big = path.join(dir, 'big.txt');
fs.writeFileSync(big, Array.from({ length: 300 }, (_, i) => String(i + 1).padStart(4, '0') + ' ' + 'x'.repeat(800)).join('\n') + '\n');

const ask = async (args) => {
    const envelope = {
        version: 1, requestId: randomUUID(), component: 'file',
        budget: { timeoutMs: 30000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root, scope: 'resume-test', tool: 'inspect_local_file', args, read_only: false, deny_roots: [], deny_credential_names: true },
    };
    const child = spawn(worker, ['--serve'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk.toString('utf8'); });
    child.stdin.write(JSON.stringify(envelope) + '\n');
    const answer = await new Promise((resolve) => {
        const timer = setTimeout(() => { child.kill(); resolve(null); }, 20000);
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
            catch {
                // A frame split across chunks: wait for the rest.
            }
        });
    });
    return answer ?? {};
};

test('a truncated read that carries no reference still advances', async () => {
    const answer = await ask({ path: big, offset: 1, limit: 2000 });
    const items = answer.items ?? [];
    assert.ok(items.length > 1, 'the fixture is big enough to be cut: ' + JSON.stringify(answer).slice(0, 200));
    assert.equal(answer.truncated, true, 'the read reports itself as cut');
    assert.equal(answer.reference ?? null, null, 'no storage was granted, so there is no reference');
    // A partially displayed last line has to be read again, so the resume position sits on it
    // rather than past it. What must never happen is the window start (1).
    const partial = items[items.length - 1]?.truncatedInLine === true ? 1 : 0;
    assert.equal(answer.nextOffset, 1 + items.length - partial,
        'the resume position must follow the delivered items, not restart the window');
    assert.ok(answer.nextOffset > 1, 'a cut read must advance');
});

test('following nextOffset reaches the end instead of repeating the first page', async () => {
    const first = await ask({ path: big, offset: 1, limit: 2000 });
    const second = await ask({ path: big, offset: first.nextOffset, limit: 2000 });
    const firstLine = (first.items ?? [])[0]?.line;
    const secondLine = (second.items ?? [])[0]?.line;
    assert.equal(firstLine, 1);
    assert.ok(secondLine > firstLine, 'the second page starts after the first: ' + secondLine);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));