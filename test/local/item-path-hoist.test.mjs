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
    // Twenty rows, not two hundred: past the joined budget this projection collapses the page into
    // one string, and the hoist has nothing left to hoist. Keep this case under the budget so it
    // still measures the hoist itself.
    const value = page(20);
    // The baseline is what the worker sent, not another pass through this projection.
    const before = JSON.stringify(value);
    const after = toOutcome('inspect_local_file', { path: file, offset: 1, limit: 20 }, value);
    assert.equal(after.data.path, file, 'the envelope names the file');
    assert.ok(after.data.items.every((item) => item.path === undefined), 'rows leave the path out');
    assert.deepEqual(rebuild(after.data), value.items, 'every row rebuilds byte for byte');
    const saved = 1 - JSON.stringify(after).length / before.length;
    assert.ok(saved > 0.4, `a 20-line page loses at least 40% of its characters, lost ${(saved * 100).toFixed(1)}%`);
});

test('a page past the joined budget is collapsed instead, and still rebuilds', () => {
    // The two savings compete for the same characters. Above the budget joined wins, so the rows
    // must come back out of the string rather than out of the envelope.
    const value = page(200);
    const after = toOutcome('inspect_local_file', { path: file, offset: 1, limit: 200 }, value);
    assert.equal(after.data.items, undefined, 'joined takes over above the budget');
    assert.equal(typeof after.data.text, 'string');
    assert.deepEqual(after.data.text.split('\n'), value.items.map((item) => item.text), 'the string rebuilds every row in order');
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
    assert.equal(kept.data.groups.length, 2, 'each file gets its own group');
    assert.ok(kept.data.groups.every((group) => typeof group.path === 'string'), 'each group names its file');
});

test('tools outside the rule keep their rows untouched', () => {
    const glob = { status: 'completed', complete: true, items: ['a.js', 'b.js'] };
    const outcome = toOutcome('glob', { path: '.', pattern: ['*.js'] }, glob);
    assert.deepEqual(outcome.data.items, ['a.js', 'b.js'], 'glob rows are bare strings and stay that way');
});

test('a grep page spread over files groups its matches under one path per file', () => {
    const a = 'E:/deepseek-workspace/dsh-ops-local/lib/a.js';
    const b = 'E:/deepseek-workspace/dsh-ops-local/lib/b.js';
    const value = { status: 'completed', complete: true, items: [
        { path: a, line: 1, text: 'const x' }, { path: a, line: 9, text: 'function y' },
        { path: b, line: 3, text: 'const z' }, { path: b, line: 7, text: 'const w' }] };
    const outcome = toOutcome('grep', { path: 'E:/deepseek-workspace/dsh-ops-local/lib', pattern: 'const|function' }, value);
    assert.equal(outcome.data.groups.length, 2);
    assert.equal(outcome.data.groups[0].path, a);
    assert.deepEqual(outcome.data.groups[0].matches, [{ line: 1, text: 'const x' }, { line: 9, text: 'function y' }]);
    assert.equal(outcome.data.groups[1].path, b);
    assert.equal(outcome.data.items, undefined, 'the flat rows are replaced by the groups');
    const rebuilt = outcome.data.groups.flatMap((g) => g.matches.map((m) => ({ ...m, path: g.path })));
    const canon = (x) => JSON.stringify(Object.keys(x).sort().reduce((acc, k) => ({ ...acc, [k]: x[k] }), {}));
    assert.deepEqual(rebuilt.map(canon), value.items.map(canon), 'every match rebuilds in the original order');
    assert.ok(1 - JSON.stringify(outcome).length / JSON.stringify(value).length > 0.1, 'grouping shrinks a spread page');
});

test('a count-mode grep page (path + count rows) is left flat', () => {
    const a = 'E:/deepseek-workspace/dsh-ops-local/lib/a.js';
    const b = 'E:/deepseek-workspace/dsh-ops-local/lib/b.js';
    const value = { status: 'completed', complete: true, items: [{ path: a, count: 2 }, { path: b, count: 3 }] };
    const outcome = toOutcome('grep', { path: 'E:/deepseek-workspace/dsh-ops-local/lib', pattern: 'x', outputMode: 'count' }, value);
    assert.equal(outcome.data.groups, undefined, 'count rows are not line matches');
    assert.equal(outcome.data.items.length, 2);
});

test('a page without items streams through unchanged', () => {
    const none = toOutcome('inspect_local_file', { path: file, offset: 1, limit: 200 }, { status: 'completed', complete: true });
    assert.equal(none.data.items, undefined, 'no items means nothing to hoist');
});

test('only grep groups rows: a mixed-path inspect page stays flat', () => {
    const mixed = toOutcome('inspect_local_file', { path: file, offset: 1, limit: 200 }, { status: 'completed', complete: true,
        items: [{ path: file, line: 1, text: 'x' }, { path: 'E:/deepseek-workspace/dsh-ops-local/lib/config.js', line: 2, text: 'y' }] });
    assert.equal(mixed.data.groups, undefined, 'only grep turns rows into groups');
    assert.equal(mixed.data.items.length, 2, 'the mixed rows stay as items');
    assert.equal(mixed.data.path, undefined);
});

test('grouping keeps extra fields on a match', () => {
    const a = 'E:/deepseek-workspace/dsh-ops-local/lib/a.js';
    const b = 'E:/deepseek-workspace/dsh-ops-local/lib/b.js';
    const value = { status: 'completed', complete: true, items: [
        { path: a, line: 1, text: 'const x', kind: 'def' },
        { path: b, line: 2, text: 'const y', kind: 'use' }] };
    const outcome = toOutcome('grep', { path: 'E:/deepseek-workspace/dsh-ops-local/lib', pattern: 'const' }, value);
    assert.deepEqual(outcome.data.groups[0].matches, [{ line: 1, text: 'const x', kind: 'def' }], 'a match keeps its extra fields');
    assert.deepEqual(outcome.data.groups[1].matches, [{ line: 2, text: 'const y', kind: 'use' }]);
});

