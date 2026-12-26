// The release archive is built by this repository, not by git and not by a platform tool: the
// payload is no longer committed, and both the zip and the tar must carry names outside ASCII
// unchanged. A stored zip with the UTF-8 flag and a plain ustar header are the whole contract.
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collect, writeTarGz, writeZip } from '../../bin/zip.mjs';
import { extractZip } from '../../bin/unzip.mjs';

const scratch = () => mkdtempSync(path.join(tmpdir(), 'archive-'));
const entries = [
    { name: 'docs/升级与卸载.md', data: Buffer.from('# 中文标题', 'utf8') },
    { name: 'runtime/win32-x64/dsh-ops-worker.exe', data: Buffer.from([0x4d, 0x5a, 0x00, 0xff]) },
    { name: 'locale/empty.json', data: Buffer.alloc(0) },
];

test('a zip written here reads back with its names, bytes and empty file intact', () => {
    const dir = scratch(), out = path.join(dir, 'a.zip');
    assert.equal(writeZip(entries, out), 3);
    const back = path.join(dir, 'back');
    extractZip(out, back);
    assert.deepEqual(readdirSync(path.join(back, 'docs')), ['升级与卸载.md']);
    assert.equal(readFileSync(path.join(back, 'docs', '升级与卸载.md'), 'utf8'), '# 中文标题');
    assert.deepEqual([...readFileSync(path.join(back, 'runtime', 'win32-x64', 'dsh-ops-worker.exe'))], [0x4d, 0x5a, 0x00, 0xff]);
    assert.equal(readFileSync(path.join(back, 'locale', 'empty.json')).length, 0);
});

test('the tar half lists every entry under the name it was given', () => {
    const dir = scratch(), out = path.join(dir, 'a.tar.gz');
    assert.equal(writeTarGz(entries, out), 3);
    const listed = execFileSync('tar', ['-tzf', out], { encoding: 'utf8' }).split(/\r?\n/u).filter(Boolean);
    assert.equal(listed.length, 3);
    assert.ok(listed.includes('runtime/win32-x64/dsh-ops-worker.exe'), listed.join(','));
    assert.ok(listed.includes('locale/empty.json'), listed.join(','));
    // The Chinese name is asserted through a byte count: some tar builds re-encode it for display.
    assert.equal(Buffer.byteLength(listed.find(n => n.startsWith('docs/')), 'utf8'), Buffer.byteLength('docs/升级与卸载.md', 'utf8'));
});

test('collect walks a tree and can exclude a subtree', () => {
    const dir = scratch();
    mkdirSync(path.join(dir, 'keep'), { recursive: true });
    mkdirSync(path.join(dir, 'skip'), { recursive: true });
    writeFileSync(path.join(dir, 'keep', 'a.txt'), 'a');
    writeFileSync(path.join(dir, 'skip', 'b.txt'), 'b');
    const names = collect(dir, { exclude: (rel) => rel.startsWith('skip') }).map((e) => e.name);
    assert.deepEqual(names, ['keep/a.txt']);
});