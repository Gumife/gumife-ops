import test from 'node:test';
import assert from 'node:assert/strict';

import { describeBatchOverlap, withBatchOverlapAdvice } from '../../lib/execution/batch-advice.js';

const shipped = message => ({
    status: 'error',
    error: { code: 'PATH_RESTRICTED', phase: 'preflight', retryable: false, effectState: 'none',
        message: message ?? 'Protected, overlapping, cyclic or dependent batch paths',
        nextAction: 'Inspect the real path and linked/special components; do not bypass no-follow protection.' },
});

test('a repeated destination is named with both operations', () => {
    const said = describeBatchOverlap([
        { op: 'copy', path: 'small.txt', to: 'staging.txt' },
        { op: 'move', path: 'staging.txt', to: 'final.txt' },
    ]);
    assert.match(said, /"staging\.txt" in operation 2 \(move staging\.txt -> final\.txt\) was already used by operation 1 \(copy small\.txt -> staging\.txt\)/);
    assert.match(said, /Split the dependent operations into separate batches/);
});

test('a nested operand counts as the same path', () => {
    const said = describeBatchOverlap([
        { op: 'copy', path: 'docs', to: 'docs-copy' },
        { op: 'remove', path: 'docs-copy/report.txt' },
    ]);
    assert.match(said, /"docs-copy\/report\.txt" in operation 2/);
    assert.match(said, /operation 1 \(copy docs -> docs-copy\)/);
});

test('overlap is case-insensitive, like the worker preflight', () => {
    const said = describeBatchOverlap([
        { op: 'copy', path: 'Notes.TXT', to: 'b.txt' },
        { op: 'remove', path: 'notes.txt' },
    ]);
    assert.match(said, /already used by operation 1/);
});

test('backslashes and ./ prefixes are normalised before comparing', () => {
    const said = describeBatchOverlap([
        { op: 'copy', path: '.\\a\\b.txt', to: 'c.txt' },
        { op: 'remove', path: 'a/b.txt' },
    ]);
    assert.match(said, /"a\/b\.txt" in operation 2/);
});

test('a protected path is named as protected, not as a repeat', () => {
    const said = describeBatchOverlap([{ op: 'remove', path: 'keep/me.txt' }], ['keep']);
    assert.equal(said, '"keep/me.txt" in operation 1 (remove keep/me.txt) overlaps the protected path "keep".');
});

test('disjoint operations and unreadable input produce no sentence', () => {
    assert.equal(describeBatchOverlap([
        { op: 'copy', path: 'a.txt', to: 'b.txt' },
        { op: 'remove', path: 'c.txt' },
    ]), undefined);
    assert.equal(describeBatchOverlap(undefined), undefined);
    assert.equal(describeBatchOverlap([null, 'nope']), undefined);
});

test('the refusal keeps the worker sentence and appends the named operand', () => {
    const failure = shipped();
    const advised = withBatchOverlapAdvice(failure, {
        operations: [{ op: 'copy', path: 'a.txt', to: 'b.txt' }, { op: 'remove', path: 'b.txt' }],
    });
    assert.equal(advised.error.code, 'PATH_RESTRICTED');
    assert.ok(advised.error.message.startsWith('Protected, overlapping, cyclic or dependent batch paths: '));
    assert.match(advised.error.message, /"b\.txt" in operation 2/);
    assert.equal(failure.error.message, 'Protected, overlapping, cyclic or dependent batch paths');
    assert.equal(advised.error.nextAction, failure.error.nextAction);
});

test('other failures and unexplainable refusals pass through untouched', () => {
    const other = { status: 'error', error: { code: 'INVALID_ARGUMENT', message: 'copy/move require to; remove forbids to' } };
    assert.equal(withBatchOverlapAdvice(other, { operations: [] }), other);
    const opaque = shipped('Protect the real path, not a symlink/junction alias');
    assert.equal(withBatchOverlapAdvice(opaque, { operations: [{ op: 'remove', path: 'a.txt' }] }), opaque);
    const unexplained = shipped();
    assert.equal(withBatchOverlapAdvice(unexplained, { operations: [{ op: 'remove', path: 'a.txt' }] }), unexplained);
    assert.equal(withBatchOverlapAdvice(undefined, {}), undefined);
});
test('a different PATH_RESTRICTED refusal is not given an overlap story', () => {
    const alias = { status: 'error', error: { code: 'PATH_RESTRICTED',
        message: 'Protect the real path, not a symlink/junction alias' } };
    const operations = [{ op: 'copy', path: 'a.txt', to: 'b.txt' }, { op: 'remove', path: 'b.txt' }];
    assert.equal(withBatchOverlapAdvice(alias, { operations }), alias);
});
