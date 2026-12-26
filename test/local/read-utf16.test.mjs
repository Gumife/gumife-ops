// Windows writes UTF-16 with a BOM for .ini/.reg and for PowerShell redirection, and a reader that
// only accepts UTF-8 turns those into "invalid encoding". A BOM is the one thing that proves the
// encoding, so it is the only thing decoded; a UTF-16 file without one is still refused rather
// than guessed.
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'read-utf16-'));

const body = 'hello 你好\nline2\n';
const le = path.join(dir, 'le.txt');
fs.writeFileSync(le, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(body, 'utf16le')]));
const beBody = Buffer.from(body, 'utf16le');
beBody.swap16();
const be = path.join(dir, 'be.txt');
fs.writeFileSync(be, Buffer.concat([Buffer.from([0xfe, 0xff]), beBody]));
const noBom = path.join(dir, 'nobom.txt');
fs.writeFileSync(noBom, Buffer.from(body, 'utf16le'));
const utf8 = path.join(dir, 'u8.txt');
fs.writeFileSync(utf8, body);

const ask = async (file) => {
    const envelope = { version: 1, requestId: randomUUID(), component: 'file',
        budget: { timeoutMs: 20000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root, scope: 'utf16-test', tool: 'inspect_local_file', args: { path: file, limit: 10 }, read_only: true, deny_roots: [], deny_credential_names: true } };
    const child = spawn(worker, ['--serve'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk.toString('utf8'); });
    child.stdin.write(JSON.stringify(envelope) + '\n');
    const answer = await new Promise((resolve) => {
        const timer = setTimeout(() => { child.kill(); resolve({}); }, 20000);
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
            catch { /* split frame: wait for the rest */ }
        });
    });
    return answer;
};

test('UTF-16 little endian with a BOM is decoded, not refused', async () => {
    const answer = await ask(le);
    assert.equal(answer.error, undefined, 'no refusal: ' + JSON.stringify(answer.error ?? null));
    assert.equal(answer.items?.[0]?.text, 'hello 你好');
    assert.equal(answer.lineCount, 2, 'the line count follows decoded text, not LF bytes');
});

test('UTF-16 big endian with a BOM is decoded too', async () => {
    const answer = await ask(be);
    assert.equal(answer.items?.[0]?.text, 'hello 你好');
});

test('a BOM-less file is never guessed into UTF-16', async () => {
    // Its bytes happen to be valid UTF-8 (NULs are), so it reads as that: the guard is that the
    // decoded text still carries the NULs instead of the Japanese characters UTF-16 would give.
    const answer = await ask(noBom);
    const text = answer.items?.[0]?.text ?? '';
    assert.ok(text.includes('\u0000'), 'no BOM means no UTF-16 guess: ' + JSON.stringify(text.slice(0, 20)));
    assert.ok(!text.includes('你好'), 'the UTF-16 reading must not be used');
});

test('UTF-8 behaves exactly as before', async () => {
    const answer = await ask(utf8);
    assert.equal(answer.items?.[0]?.text, 'hello 你好');
    assert.equal(answer.lineCount, 2);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));