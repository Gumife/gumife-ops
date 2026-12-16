import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { CHARS_PER_TOKEN, PREVIEW_ITEMS, SPILL_THRESHOLD_CHARS, SPILL_THRESHOLD_TOKENS, estimatedTokens, shouldSpill, spillResult } from '../../lib/execution/spill.js';
import { sessionTempDir, spillDir } from '../../lib/session-temp.js';
import { canonicalOutput } from '../../lib/projections/ptc/canonical-schema.js';

const here = dirname(fileURLToPath(import.meta.url));
const FILES = readFileSync(join(here, '..', '..', 'lib', 'execution', 'files.js'), 'utf8');
const items = (count, width) => Array.from({ length: count }, (_, index) => ({ path: 'E:/x/a.txt', line: index + 1, text: 'x'.repeat(width) }));
const page = (count, width) => ({ status: 'completed', complete: false, nextOffset: count + 1, total: count + 10, items: items(count, width) });

test('a small page stays inline', () => {
    assert.equal(shouldSpill(page(3, 10)), false, 'too few rows to preview');
    assert.equal(shouldSpill({ ...page(40, 10) }), false, 'large row count but small text');
});

test('the budget is a token estimate, and the byte threshold is derived from it', () => {
    assert.equal(CHARS_PER_TOKEN, 4);
    assert.equal(SPILL_THRESHOLD_CHARS, SPILL_THRESHOLD_TOKENS * CHARS_PER_TOKEN);
    // Six rows is enough to preview, so only the budget decides.
    assert.equal(shouldSpill(page(6, 5000)), false, '30 KB stays inline');
    assert.equal(shouldSpill(page(6, 6000)), true, '36 KB is past the budget');
});

test('a non-ASCII receipt is measured as tokens, not as characters', () => {
    assert.equal(estimatedTokens('abcd'), 1, 'four ASCII characters are one token');
    assert.equal(estimatedTokens('测试数据'), 4, 'each wide character is about one token');
    // 9,000 Chinese characters are about 9,000 tokens - past an 8,000-token budget - while
    // their UTF-16 length is a quarter of the 32,000-character figure this budget derives.
    const wide = (count) => ({ status: 'completed', complete: false, nextOffset: 2, total: 2,
        items: Array.from({ length: 6 }, () => ({ path: 'E:/x/a.txt', line: 1, text: '测'.repeat(count) })) });
    const chinese = wide(1500);
    assert.ok(JSON.stringify(chinese).length < SPILL_THRESHOLD_CHARS, 'the character figure alone keeps it inline');
    assert.equal(shouldSpill(chinese), true, 'the token estimate spills it');
    // The same mass in ASCII stays inline, so the change does not tighten the ASCII path.
    assert.equal(shouldSpill(page(6, 2500)), false, '15,000 ASCII characters are 3,750 tokens');
});

test('a result the worker already stored behind a reference is not copied to disk', () => {
    const stored = { ...page(40, 2000), reference: { refId: 'ref://x/y/z' }, referenceRoot: 'E:/x' };
    assert.equal(shouldSpill(stored), false, 'the reference is the retrieval path');
    const result = spillResult(stored, { tool: 'inspect_local_file', args: { path: 'E:/x/a.txt' }, sessionId: 'session-spill-ref', readOnly: false });
    assert.equal(result, stored, 'the value passes through untouched');
    assert.equal(result.spillPath, undefined);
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
    assert.ok(file.startsWith(spillDir('session-spill-test')));
    // The write fence belongs to the session: a spill written there could never be reclaimed
    // without deleting a directory the file tools still expect.
    assert.equal(file.startsWith(sessionTempDir('session-spill-test')), false, 'the spill left the write fence');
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

test('the file wrapper spills the settled value within the worker budget', () => {
    assert.doesNotMatch(FILES, /READ_OUTPUT_BYTES/u, 'the worker still enforces maxBytes 1024..131072');
    assert.match(FILES, /return spillResult\(\{ \.\.\.normalized, sandbox:/u);
    assert.match(FILES, /readOnly: policy\.mode === 'read-only'/u);
});

test('the spill fields are allowed by the outcome schema', () => {
    const schema = canonicalOutput('inspect_local_file');
    assert.notEqual(schema.additionalProperties, false, 'unknown receipt keys are permitted');
});

// The receipt shows PREVIEW_ITEMS rows, so the resume position has to follow them. Leaving the
// worker's own nextOffset pointed past the rows the preview dropped: a caller that trusted it
// skipped them without ever seeing them.
test('a spilled receipt resumes where its preview ends, not past the dropped rows', () => {
    const spilled = spillResult(page(40, 2000), { tool: 'inspect_local_file', args: { path: 'E:/x/a.txt', offset: 1 }, sessionId: 'session-spill-resume', readOnly: false });
    assert.ok(spilled.spillPath, 'the page is spilled');
    assert.equal(spilled.items.length, PREVIEW_ITEMS);
    assert.equal(spilled.nextOffset, 1 + PREVIEW_ITEMS, 'the next read starts after the preview: ' + spilled.nextOffset);
    const later = spillResult(page(40, 2000), { tool: 'inspect_local_file', args: { path: 'E:/x/a.txt', offset: 20 }, sessionId: 'session-spill-resume', readOnly: false });
    assert.equal(later.nextOffset, 20 + PREVIEW_ITEMS, 'the base is the requested offset, not one: ' + later.nextOffset);
});
test('a spilled file list resumes from the first file the receipt did not show', () => {
    // Observed live: 8 ranges in, 5 items out, omittedItems 3 - and nextIndex 8, so the advice
    // "resume remaining files from nextIndex" pointed past the end of the request.
    const value = { status: 'partial', complete: false, total: 8, pending: 0, nextIndex: 8, nextOffset: 1, items: items(8, 5000) };
    assert.equal(shouldSpill(value), true);
    const result = spillResult(value, { tool: 'read_files', args: { files: Array.from({ length: 8 }, () => ({ path: 'E:/x/a.txt' })) }, sessionId: 'session-spill-index', readOnly: false });
    assert.equal(result.items.length, PREVIEW_ITEMS);
    assert.equal(result.omittedItems, 3);
    assert.equal(result.nextIndex, PREVIEW_ITEMS, 'the resume index follows what was delivered');
    assert.equal(result.pending, 3, 'the files it did not show are the pending ones');
});
test('the spilled receipt yields a continuation for the files it did not show', async () => {
    const { continuationFor, decodeContinuation } = await import('../../lib/projections/ptc/continuation.js');
    const requests = Array.from({ length: 8 }, (_, index) => ({ path: 'E:/x/a.txt', offset: 1 + index * 10, limit: 10 }));
    const value = { status: 'partial', complete: false, total: 8, pending: 0, nextIndex: 8, nextOffset: 1, items: items(8, 5000) };
    const spilled = spillResult(value, { tool: 'read_files', args: { files: requests }, sessionId: 'session-spill-cont', readOnly: false });
    const token = continuationFor('read_files', { files: requests }, spilled);
    assert.equal(typeof token, 'string', 'a spilled page must still be resumable');
    const next = decodeContinuation(token);
    assert.equal(next.tool, 'read_files');
    assert.deepEqual(next.args.files.map((file) => file.offset), [51, 61, 71], 'resumes at the first file the receipt withheld, not past the end');
});
