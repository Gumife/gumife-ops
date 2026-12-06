import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { PREVIEW_ITEMS, SPILL_THRESHOLD_CHARS, shouldSpill, spillResult } from '../../lib/execution/spill.js';
import { sessionTempDir } from '../../lib/session-temp.js';
import { canonicalOutput } from '../../lib/projections/ptc/canonical-schema.js';

const here = dirname(fileURLToPath(import.meta.url));
const FILES = readFileSync(join(here, '..', '..', 'lib', 'execution', 'files.js'), 'utf8');
const items = (count, width) => Array.from({ length: count }, (_, index) => ({ path: 'E:/x/a.txt', line: index + 1, text: 'x'.repeat(width) }));
const page = (count, width) => ({ status: 'completed', complete: false, nextOffset: count + 1, total: count + 10, items: items(count, width) });

test('a small page stays inline', () => {
    assert.equal(shouldSpill(page(3, 10)), false, 'too few rows to preview');
    assert.equal(shouldSpill({ ...page(40, 10) }), false, 'large row count but small text');
});

test('a large row page qualifies, a non-row receipt does not', () => {
    assert.equal(shouldSpill(page(40, 2000)), true);
    assert.equal(shouldSpill({ status: 'completed', items: 'not an array' }), false);
    assert.equal(shouldSpill({ status: 'error', items: items(40, 2000) }), false);
    assert.equal(shouldSpill({ status: 'partial', items: items(40, 2000) }), true);
});

test('the full value is written once and the receipt keeps a preview', () => {
    const value = page(40, 2000);
    const before = JSON.stringify(value);
    const result = spillResult(value, { tool: 'inspect_local_file', args: { path: 'E:/x/a.txt' }, sessionId: 'session-spill-test', readOnly: false });
    assert.equal(JSON.stringify(value), before, 'the caller value is not mutated');
    assert.equal(result.items.length, PREVIEW_ITEMS);
    assert.equal(result.omittedItems, 40 - PREVIEW_ITEMS);
    assert.ok(result.spillBytes > SPILL_THRESHOLD_CHARS);
    assert.match(result.nextAction, /ops_inspect_local_file/u);
    const file = result.spillPath;
    assert.ok(file.startsWith(sessionTempDir('session-spill-test')));
    const stored = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(stored.items.length, 40);
    if (process.platform !== 'win32')
        assert.equal(statSync(file).mode & 0o777, 0o600, 'the spill is owner-only where the mode is honored');
});

test('a read-only scope and a missing session both pass through untouched', () => {
    const value = page(40, 2000);
    assert.strictEqual(spillResult(value, { tool: 'inspect_local_file', args: {}, sessionId: 's', readOnly: true }), value);
    assert.strictEqual(spillResult(value, { tool: 'inspect_local_file', args: {}, sessionId: undefined, readOnly: false }), value);
});

test('the file wrapper raises the read budget and spills the settled value', () => {
    assert.match(FILES, /envelope\.budget\.maxBytes = Math\.max\(envelope\.budget\.maxBytes, READ_OUTPUT_BYTES\)/u);
    assert.match(FILES, /return spillResult\(\{ \.\.\.normalized, sandbox:/u);
    assert.match(FILES, /readOnly: policy\.mode === 'read-only'/u);
});

test('the spill fields are allowed by the outcome schema', () => {
    const schema = canonicalOutput('inspect_local_file');
    assert.notEqual(schema.additionalProperties, false, 'unknown receipt keys are permitted');
});
