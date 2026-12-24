// The usage ledger is the only history of what this plugin did. A field it omits cannot be
// aggregated afterwards, so the shapes that were invisible before are pinned here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { outcomeFailure, outcomePaged } from '../../lib/kernel/tool-usage.js';

test('a failure with no error object still gets a countable code', () => {
    // The host rejects an unknown tool before the plugin sees a receipt: status only, no error.
    assert.deepEqual(outcomeFailure({ status: 'error' }), { code: 'UNSTRUCTURED' });
    assert.deepEqual(outcomeFailure({ status: 'rejected' }), { code: 'UNSTRUCTURED' });
});

test('a structured failure keeps its own code and phase', () => {
    assert.deepEqual(outcomeFailure({ status: 'error', error: { code: 'NOT_FOUND', phase: 'verify' } }),
        { code: 'NOT_FOUND', phase: 'verify' });
});

test('a success records no failure fields at all', () => {
    assert.deepEqual(outcomeFailure({ status: 'completed' }), {});
});

test('only an unfinished page counts as paged', () => {
    assert.deepEqual(outcomePaged({ nextOffset: 11, complete: false }), { paged: true });
    assert.deepEqual(outcomePaged({ continuation: 'token' }), { paged: true });
    // A finished page reports nextOffset too — as the position after the last row.
    assert.deepEqual(outcomePaged({ nextOffset: 40, complete: true }), { paged: false });
    assert.deepEqual(outcomePaged({ complete: false }), { paged: false });
});
