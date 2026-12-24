import { test } from 'node:test';
import assert from 'node:assert/strict';
import { continuationFor } from '../../lib/projections/ptc/continuation.js';
import { decodeContinuation } from '../../lib/projections/ptc/continuation.js';

const page = (offset, limit, extra) => continuationFor('inspect_local_file',
    { path: 'a.txt', offset, limit },
    { status: 'partial', nextOffset: offset === 0 ? limit + 1 : offset + limit, lineCount: 500, ...extra });

test('a continuation finishes the rest of the file in one call', () => {
    const token = continuationFor('inspect_local_file', { path: 'a.txt', offset: 1, limit: 200 },
        { status: 'partial', nextOffset: 201, lineCount: 500 });
    const decoded = decodeContinuation(token);
    assert.equal(decoded.args.offset, 201);
    assert.equal(decoded.args.limit, 300, 'remaining lines, not the same page size again');
});

test('a long file is capped so one page cannot swallow the output budget', () => {
    const token = continuationFor('inspect_local_file', { path: 'a.txt', offset: 1, limit: 200 },
        { status: 'partial', nextOffset: 201, lineCount: 20000 });
    assert.equal(decodeContinuation(token).args.limit, 1000);
});

test('an explicit large limit is never shrunk', () => {
    const token = continuationFor('inspect_local_file', { path: 'a.txt', offset: 1, limit: 5000 },
        { status: 'partial', nextOffset: 5001, lineCount: 6000 });
    assert.equal(decodeContinuation(token).args.limit, 5000);
});

test('no lineCount keeps the caller page size', () => {
    const token = continuationFor('inspect_local_file', { path: 'a.txt', offset: 1, limit: 200 },
        { status: 'partial', nextOffset: 201 });
    assert.equal(decodeContinuation(token).args.limit, 200);
});

test('offset 0 still advances past the replayed first page', () => {
    const token = continuationFor('inspect_local_file', { path: 'a.txt', offset: 0, limit: 200 },
        { status: 'partial', nextOffset: 201, lineCount: 500 });
    const decoded = decodeContinuation(token);
    assert.equal(decoded.args.offset, 201, 'offset 0 and 1 ask for the same page');
    assert.equal(decoded.args.limit, 300);
});

test('a page that ended on the last line has nothing to continue', () => {
    const token = continuationFor('inspect_local_file', { path: 'a.txt', offset: 1, limit: 123 },
        { status: 'partial', nextOffset: 124, lineCount: 123 });
    assert.equal(token, undefined, 'offset 124 on a 123-line file would return no rows');
});

test('a late page that ends exactly on the last line has nothing to continue', () => {
    const token = continuationFor('inspect_local_file', { path: 'a.txt', offset: 180, limit: 111 },
        { status: 'partial', nextOffset: 291, lineCount: 290 });
    assert.equal(token, undefined);
});

test('the line just before the end still continues', () => {
    const token = continuationFor('inspect_local_file', { path: 'a.txt', offset: 1, limit: 121 },
        { status: 'partial', nextOffset: 122, lineCount: 123 });
    assert.equal(decodeContinuation(token).args.offset, 122);
    assert.equal(decodeContinuation(token).args.limit, 121, 'an explicit limit is never shrunk');
});
