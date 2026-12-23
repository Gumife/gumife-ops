import test from 'node:test';
import assert from 'node:assert/strict';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';

const rows = (n) => Array.from({ length: n }, (_, i) => ({ line: i + 1, text: 'line ' + (i + 1) + ' of a page' }));
const page = (n, extra = {}) => ({ status: 'completed', path: 'C:/x/y.txt', bytes: 4000, lineCount: n, revision: 'r', total: n, nextOffset: n + 1, complete: false, truncated: false, items: rows(n), ...extra });
const run = (v, limit) => toOutcome('inspect_local_file', { path: 'C:/x/y.txt', offset: 1, limit }, v).data ?? {};

test('a large plain page becomes one LF-joined string', () => {
  const out = run(page(200), 200);
  assert.equal(out.items, undefined, 'the array must be dropped');
  assert.equal(typeof out.text, 'string');
  const lines = out.text.split('\n');
  assert.equal(lines.length, 200);
  assert.equal(lines[0], 'line 1 of a page');
  assert.equal(lines[199], 'line 200 of a page', 'order stays the file order');
});

test('a small page keeps its array', () => {
  const out = run(page(3), 3);
  assert.equal(out.text, undefined, 'below the budget the envelopes are not worth collapsing');
  assert.equal(out.items.length, 3);
});

test('a clipped row keeps the array', () => {
  const big = page(200);
  big.items[5] = { ...big.items[5], truncatedInLine: true, bytesTotal: 90000 };
  const out = run(big, 200);
  assert.equal(out.text, undefined, 'a clipping field must survive as a field, not vanish into a string');
  assert.equal(out.items.length, 200);
});

test('a non-contiguous page keeps the array', () => {
  const gapped = page(200);
  gapped.items[7] = { line: 999, text: 'elsewhere' };
  const out = run(gapped, 200);
  assert.equal(out.text, undefined, 'position must stay derivable; a gap breaks that');
});
