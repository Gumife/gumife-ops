import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';

// Derived from this file: the row paths must be as long as real ones for the
// hoisting savings below to mean anything.
const REPO_ROOT = path.resolve(new URL('../../', import.meta.url).pathname.replace(/^\//, ''));


const file = `${REPO_ROOT}/package.json`;
const entry = (n, path = file) => ({ path, status: 'completed', complete: true, bytes: n * 5, changed: 0, failed: 0, lineCount: n, matched: 0, nextOffset: n + 1, omitted: 0, skipped: 0, total: n, truncated: false, phase: 'read',
  items: Array.from({ length: n }, (_, i) => ({ line: i + 1, path, text: `line ${i + 1}` })) });
const rebuild = (e) => e.items.map((item) => ({ ...item, path: item.path ?? e.path }));

test('read_files hoists each file page path onto the file entry', () => {
  const value = { status: 'completed', complete: true, items: [entry(60)] };
  const before = JSON.stringify(value).length;
  const out = toOutcome('read_files', { files: [{ path: file, offset: 1, limit: 60 }] }, value);
  const e = out.data.items[0];
  assert.equal(e.path, file, 'file entry names the file');
  assert.ok(e.items.every((it) => it.path === undefined), 'rows leave path out');
  assert.deepEqual(rebuild(e), value.items[0].items, 'every row rebuilds byte for byte');
  assert.ok(1 - JSON.stringify(out).length / before > 0.3, `a 60-row page loses at least 30% (lost ${(100 - JSON.stringify(out).length / before * 100).toFixed(1)}%)`);
});

test('mixed, single-row, or mismatched paths stay as they are', () => {
  const single = { status: 'completed', complete: true, items: [entry(1)] };
  const o1 = toOutcome('read_files', { files: [{ path: file, offset: 1, limit: 1 }] }, single);
  assert.equal(o1.data.items[0].items[0].path, file, 'a one-row page keeps its path');
  const mixed = { status: 'completed', complete: true, items: [entry(2)] }; mixed.items[0].items[1].path = `${REPO_ROOT}/other.json`;
  const o2 = toOutcome('read_files', { files: [{ path: file, offset: 1, limit: 2 }] }, mixed);
  assert.equal(o2.data.items[0].items[1].path, `${REPO_ROOT}/other.json`, 'a row with a different path keeps it');
  const noPath = { status: 'completed', complete: true, items: [entry(2)] }; delete noPath.items[0].path;
  const o3 = toOutcome('read_files', { files: [{ path: file, offset: 1, limit: 2 }] }, noPath);
  assert.equal(o3.data.items[0].items[0].path, file, 'no file-level path means nothing is hoisted');
});

test('other tools are untouched', () => {
  const other = { status: 'completed', complete: true, items: [entry(2)] };
  const out = toOutcome('glob', { path: '.', pattern: ['*.js'] }, other);
  assert.equal(out.data.items[0].items[0].path, file);
});