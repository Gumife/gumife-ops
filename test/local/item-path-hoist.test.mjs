// A single-file page repeated the same absolute path on every row: 48% of a 200-line receipt.
// The envelope now carries it once and the rows leave it out, so `item.path ?? data.path` must
// rebuild exactly what the worker sent.
import assert from 'node:assert/strict';
import test from 'node:test';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';

const file = 'E:/deepseek-workspace/dsh-ops-local/native/Cargo.lock';
const page = (count, path = file) => ({
    status: 'completed', complete: true, matched: 0, skipped: 0, failed: 0, changed: 0,
    lineCount: count, nextOffset: count + 1, truncated: false, omitted: 0,
    items: Array.from({ length: count }, (_, index) => ({ path, line: index + 1, text: `line ${index + 1}` })),
});
const rebuild = (data) => data.items.map((item) => ({ path: item.path ?? data.path, line: item.line, text: item.text }));

test('a single-file page carries the path once, on the envelope', () => {
    const value = page(200);
    // The baseline is what the worker sent, not another pass through this projection.
    const before = JSON.stringify(value);
    const after = toOutcome('inspect_local_file', { path: file, offset: 1, limit: 200 }, value);
    assert.equal(after.data.path, file, 'the envelope names the file');
    assert.ok(after.data.items.every((item) => item.path === undefined), 'rows leave the path out');
    assert.deepEqual(rebuild(after.data), value.items, 'every row rebuilds byte for byte');
    const saved = 1 - JSON.stringify(after).length / before.length;
    assert.ok(saved > 0.4, `a 200-line page loses at least 40% of its characters, lost ${(saved * 100).toFixed(1)}%`);
});

test('a page whose rows disagree keeps every per-row path', () => {
    const value = page(2);
    value.items[1].path = 'E:/deepseek-workspace/dsh-ops-local/lib/config.js';
    const outcome = toOutcome('inspect_local_file', { path: file, offset: 1, limit: 2 }, value);
    assert.equal(outcome.data.path, undefined);
    assert.equal(outcome.data.items[0].path, file);
});

test('a one-line page and an envelope that already has a path are left alone', () => {
    // Hoisting a single row would add an envelope key and save nothing, so it stays put.
    const single = toOutcome('inspect_local_file', { path: file, offset: 1, limit: 1 }, page(1));
    assert.equal(single.data.items[0].path, file, 'a one-row page keeps its only path');
    const pinned = toOutcome('inspect_local_file', { path: file, offset: 1, limit: 3 }, { ...page(3), path: file });
    assert.equal(pinned.data.items[0].path, file, 'an existing envelope path is not rewritten');
});

test('a one-file grep page carries the path once, and a page spread over files keeps every row', () => {
    const oneFile = { status: 'completed', complete: true,
        items: Array.from({ length: 74 }, (_, index) => ({ path: file, line: index + 1, text: 'const x = 1;' })) };
    const before = JSON.stringify(oneFile).length;
    const outcome = toOutcome('grep', { path: file, pattern: 'const' }, oneFile);
    assert.equal(outcome.data.path, file, 'the envelope names the only file');
    assert.ok(outcome.data.items.every((item) => item.path === undefined), 'rows leave the path out');
    assert.ok(outcome.data.items.every((item) => (item.path ?? outcome.data.path) === file), 'every row rebuilds');
    const saved = 1 - JSON.stringify(outcome).length / before;
    assert.ok(saved > 0.3, `a one-file grep page loses at least 30% of its characters, lost ${(saved * 100).toFixed(1)}%`);

    const spread = { status: 'completed', complete: true, items: [
        { path: file, line: 1, text: 'a' },
        { path: 'E:/deepseek-workspace/dsh-ops-local/lib/config.js', line: 2, text: 'b' }] };
    const kept = toOutcome('grep', { path: 'E:/deepseek-workspace/dsh-ops-local/lib', pattern: 'x' }, spread);
    assert.equal(kept.data.path, undefined, 'a page spread over files has no single path');
    assert.ok(kept.data.items.every((item) => typeof item.path === 'string'), 'each row keeps its own file');
});

test('tools outside the rule keep their rows untouched', () => {
    const glob = { status: 'completed', complete: true, items: ['a.js', 'b.js'] };
    const outcome = toOutcome('glob', { path: '.', pattern: ['*.js'] }, glob);
    assert.deepEqual(outcome.data.items, ['a.js', 'b.js'], 'glob rows are bare strings and stay that way');
});
