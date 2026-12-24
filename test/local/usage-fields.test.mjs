// The usage ledger is the only history of what this plugin did. A field it omits cannot be
// aggregated afterwards, so the shapes that were invisible before are pinned here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { noteRepeat, outcomeFailure, outcomePaged } from '../../lib/kernel/tool-usage.js';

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

test('a repeat hands back the digest that says what repeated', () => {
    // Without this the ledger can only say two calls matched, not whether the second one retried
    // a failure or re-read a success — the difference the earlier reading of this data missed.
    const first = noteRepeat('sess-digest', 'read', '{"path":"a"}');
    const again = noteRepeat('sess-digest', 'read', '{"path":"a"}');
    const other = noteRepeat('sess-digest', 'read', '{"path":"b"}');
    assert.equal(first.repeat, false, 'the first call cannot repeat anything');
    assert.equal(again.repeat, true, 'the identical call inside the window repeats');
    assert.equal(again.digest, first.digest, 'the same arguments give the same digest');
    assert.notEqual(other.digest, first.digest, 'different arguments give a different digest');
});

test('the digest identifies arguments without carrying them', () => {
    const { digest } = noteRepeat('sess-privacy', 'read', '{"path":"C:/secret/id_rsa"}');
    assert.match(digest, /^[0-9a-f]{32}$/u, 'a 128-bit hex digest');
    assert.ok(!digest.includes('secret'), 'no argument text survives');
    assert.ok(!digest.includes('id_rsa'), 'no path text survives');
});
