// A move is a rename with no copy-delete fallback. The native layer answers a cross-volume
// attempt with a bare `ACCESS_DENIED (os error 5)`; measured 2026-12-17 as
// `move: 拒绝访问。 (os error 5)`, which reads like a permission problem.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { crossVolumeMove } from '../../lib/execution/files.js';

const SOURCE = readFileSync(new URL('../../lib/execution/files.js', import.meta.url), 'utf8');

test('one volume passes, in either spelling', () => {
    assert.equal(crossVolumeMove('E:\\work\\a.txt', 'E:\\work\\b.txt'), undefined);
    assert.equal(crossVolumeMove('e:\\work\\a.txt', 'E:\\work\\b.txt'), undefined);
});

test('two volumes name both roots and the way out', () => {
    const message = crossVolumeMove('C:\\Temp\\a.txt', 'E:\\work\\b.txt');
    assert.equal(typeof message, 'string');
    assert.match(message, /cannot cross volumes/u);
    assert.match(message, /C:/u);
    assert.match(message, /E:/u);
    assert.match(message, /copy the file and remove the source/u);
});

test('names without a volume are left to the native layer', () => {
    assert.equal(crossVolumeMove('a.txt', 'b.txt'), undefined);
});

test('the move path consults the guard before the worker', () => {
    assert.match(SOURCE, /if \(tool === 'move' && destination !== undefined\)/u);
    assert.match(SOURCE, /const refusal = crossVolumeMove\(operationPath, destination\);/u);
    assert.match(SOURCE, /return failure\('ACCESS_DENIED', refusal\);/u);
});
