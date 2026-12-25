import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { ensureNiubashPayload, provisionedNiubashRoot } from '../../lib/shells/niubash-fetch.js';

const BLOCK = 512;

function header({ name, size, type = '0', mode = 0o755, linkname = '' }) {
    const block = Buffer.alloc(BLOCK);
    block.write(name, 0, 100, 'utf8');
    block.write(mode.toString(8).padStart(7, '0') + '\0', 100, 8, 'utf8');
    block.write('0000000\0', 108, 8, 'utf8');
    block.write('0000000\0', 116, 8, 'utf8');
    block.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'utf8');
    block.write('00000000000\0', 136, 12, 'utf8');
    block.write('        ', 148, 8, 'utf8');
    block.write(type, 156, 1, 'utf8');
    block.write(linkname, 157, 100, 'utf8');
    block.write('ustar\0' + '00', 257, 8, 'utf8');
    let sum = 0;
    for (const byte of block) sum += byte;
    block.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'utf8');
    return block;
}

function tarGz(entries) {
    const parts = [];
    for (const entry of entries) {
        const body = entry.body ?? Buffer.alloc(0);
        parts.push(header({ name: entry.name, size: body.length, type: entry.type ?? '0', linkname: entry.linkname ?? '' }));
        if (body.length > 0)
            parts.push(body, Buffer.alloc((BLOCK - (body.length % BLOCK)) % BLOCK));
    }
    parts.push(Buffer.alloc(BLOCK * 2));
    return gzipSync(Buffer.concat(parts));
}

function bundle(digest) {
    const root = mkdtempSync(path.join(tmpdir(), 'nb-bundle-'));
    mkdirSync(path.join(root, 'runtime', 'win32-x64', 'niubash'), { recursive: true });
    writeFileSync(path.join(root, 'runtime', 'win32-x64', 'niubash', 'provenance.json'), JSON.stringify({ url: 'https://example.invalid/nb.tgz', archiveSha256: digest }));
    return root;
}

const response = (bytes) => async () => ({ ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) });
const env = () => ({ DSH_HOME: mkdtempSync(path.join(tmpdir(), 'nb-home-')) });

test('a payload comes down, verifies, and keeps its hardlinks as links', async () => {
    const archive = tarGz([
        { name: 'niu.exe', body: Buffer.from('launcher') },
        { name: 'winuxcmd/echo.exe', body: Buffer.from('busybox') },
        { name: 'winuxcmd/true.exe', type: '1', linkname: 'winuxcmd/echo.exe' },
    ]);
    const digest = createHash('sha256').update(archive).digest('hex');
    const home = env();
    const result = await ensureNiubashPayload({ bundleRoot: bundle(digest), env: home, fetchImpl: response(archive) });
    assert.equal(result.ok, true);
    assert.equal(result.root, provisionedNiubashRoot(home));
    assert.equal(readFileSync(path.join(result.root, 'niu.exe'), 'utf8'), 'launcher');
    const echo = statSync(path.join(result.root, 'winuxcmd', 'echo.exe'));
    const hard = statSync(path.join(result.root, 'winuxcmd', 'true.exe'));
    assert.equal(hard.ino, echo.ino, 'the second name is a link to the first, not a copy');
});

test('a digest mismatch installs nothing and says so', async () => {
    const archive = tarGz([{ name: 'niu.exe', body: Buffer.from('launcher') }]);
    const home = env();
    const result = await ensureNiubashPayload({ bundleRoot: bundle('deadbeef'), env: home, fetchImpl: response(archive) });
    assert.equal(result.ok, false);
    assert.match(result.error, /does not match/);
    assert.equal(existsSync(provisionedNiubashRoot(home)), false);
});

test('an unreachable source says where to put the archive by hand', async () => {
    const home = env();
    const result = await ensureNiubashPayload({
        bundleRoot: bundle('00'),
        env: home,
        fetchImpl: async () => { throw new Error('ENOTFOUND'); },
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /download failed: ENOTFOUND/);
    assert.match(result.error, /unpack it into /);
    assert.ok(result.error.includes(provisionedNiubashRoot(home)), 'the message names the exact target');
});

test('a provisioned payload is reused without another download', async () => {
    const archive = tarGz([{ name: 'niu.exe', body: Buffer.from('launcher') }]);
    const digest = createHash('sha256').update(archive).digest('hex');
    const home = env();
    const first = await ensureNiubashPayload({ bundleRoot: bundle(digest), env: home, fetchImpl: response(archive) });
    assert.equal(first.reused, false);
    let calls = 0;
    const second = await ensureNiubashPayload({
        bundleRoot: bundle(digest),
        env: home,
        fetchImpl: async () => {
            calls += 1;
            throw new Error('must not run');
        },
    });
    assert.equal(second.reused, true);
    assert.equal(calls, 0);
});