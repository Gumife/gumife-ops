// The official `read` tool this one replaces takes one range as `file_path` (older guidance says
// `path`) plus offset and limit. A replacement that only accepts its own `files` array refuses every
// call the host's own schema taught the model; these cases pin the narrow conversion and the
// refusals that stay refusals.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { resolveReadFiles } from '../../lib/execution/read-files.js';

const cwd = process.cwd();

test('one official range becomes one entry', () => {
    const resolved = resolveReadFiles({ file_path: 'README.md', offset: 3, limit: 5 }, cwd);
    assert.equal(resolved.files.length, 1);
    assert.equal(resolved.files[0].path, path.resolve(cwd, 'README.md'));
    assert.equal(resolved.files[0].offset, 3);
    assert.equal(resolved.files[0].limit, 5);
});

test('the older `path` spelling converts too, and nulls are dropped', () => {
    const resolved = resolveReadFiles({ path: 'src/main.rs', offset: null, limit: undefined }, cwd);
    assert.equal(resolved.files.length, 1);
    assert.equal(resolved.files[0].path, path.resolve(cwd, 'src/main.rs'));
    assert.equal('offset' in resolved.files[0], false);
    assert.equal('limit' in resolved.files[0], false);
});

test('a files array is never rewritten by the single-range branch', () => {
    const resolved = resolveReadFiles({ files: [{ path: 'a.txt' }, { path: 'b.txt' }], file_path: 'ignored.txt' }, cwd);
    assert.equal(resolved.files.length, 2);
    assert.equal(resolved.files[0].path, path.resolve(cwd, 'a.txt'));
});

test('two disagreeing spellings are refused instead of guessed', () => {
    const resolved = resolveReadFiles({ path: 'a.txt', file_path: 'b.txt' }, cwd);
    assert.match(resolved.error, /disagree/u);
});

test('an empty request is still an error', () => {
    assert.match(resolveReadFiles({}, cwd).error, /files must contain 1-32/u);
    assert.match(resolveReadFiles({ files: [] }, cwd).error, /files must contain 1-32/u);
    assert.match(resolveReadFiles(null, cwd).error, /files must contain 1-32/u);
});

test('more than 32 ranges is still an error', () => {
    const files = Array.from({ length: 33 }, (_, index) => ({ path: `f${index}.txt` }));
    assert.match(resolveReadFiles({ files }, cwd).error, /files must contain 1-32/u);
});
