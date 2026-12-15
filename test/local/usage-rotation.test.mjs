/** Three ledgers, one ceiling: usage is the only one that also has to keep its history readable. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readUsage, recordUsage, usagePath } from '../../lib/kernel/tool-usage.js';

const home = () => { const root = mkdtempSync(path.join(tmpdir(), 'ops-usage-rotate-')); mkdirSync(path.join(root, 'dsh-ops'), { recursive: true }); return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) }; };
const line = (api, ms = 1) => JSON.stringify({ ts: new Date().toISOString(), api, status: 'completed', ok: true, ms }) + String.fromCharCode(10);

test('the rotated file is read first, so a rotation does not halve the history', () => {
    const { root, cleanup } = home();
    const file = usagePath(root);
    writeFileSync(file, line('glob', 1) + line('glob', 2));
    writeFileSync(file + '.1', line('read_files', 3));
    const rows = readUsage(file);
    assert.deepEqual(rows.map(row => [row.api, row.ms]), [['read_files', 3], ['glob', 1], ['glob', 2]], 'oldest first, rotated file ahead');
    cleanup();
});

test('a torn line in the rotated file costs only that line', () => {
    const { root, cleanup } = home();
    const file = usagePath(root);
    writeFileSync(file + '.1', 'not json' + String.fromCharCode(10) + line('grep', 4));
    writeFileSync(file, line('glob', 5));
    assert.deepEqual(readUsage(file).map(row => row.api), ['grep', 'glob']);
    cleanup();
});

test('a missing ledger reads as nothing, as before', () => {
    const { root, cleanup } = home();
    assert.deepEqual(readUsage(usagePath(root)), []);
    cleanup();
});

test('an oversized ledger is rotated once, and the new line lands in the fresh file', () => {
    // Rotation is once per process, so this case runs last in this file.
    const { root, cleanup } = home();
    const file = usagePath(root);
    const row = line('glob', 6);
    const padding = Array.from({ length: Math.ceil((2 * 1024 * 1024) / row.length) + 8 }, () => row).join('');
    writeFileSync(file, padding);
    const before = statSync(file).size;
    recordUsage({ api: 'stat', status: 'completed', ok: true, partial: false, failed: false, ms: 1 }, { home: root });
    assert.equal(existsSync(file + '.1'), true, 'the old ledger is kept as .1');
    assert.equal(statSync(file + '.1').size, before, 'nothing is dropped on the way out');
    const after = readFileSync(file, 'utf8');
    assert.equal(after.trim().split(String.fromCharCode(10)).length, 1, 'the new line starts a fresh file');
    assert.equal(JSON.parse(after.trim()).api, 'stat');
    assert.ok(readUsage(file).length > 1000, 'the rotated rows are still readable');
    cleanup();
});
