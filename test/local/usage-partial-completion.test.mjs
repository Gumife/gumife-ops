// `partial_completion` is the worker's word for a partial outcome, and the projection maps it to
// one with a continuation. The ledger recorded it verbatim and the three flags did not know the
// word, so a batch that ran partly succeeded was counted as a failure.
import assert from 'node:assert/strict';
import test from 'node:test';
import { outcomeFlags, outcomeStatus, summarizeUsage } from '../../lib/kernel/tool-usage.js';

test('the worker word is normalized where the ledger writes it', () => {
    assert.equal(outcomeStatus({ status: 'partial_completion' }), 'partial');
    assert.deepEqual(outcomeFlags('partial_completion'), { ok: false, partial: true, failed: false });
    assert.equal(outcomeStatus({ status: 'completed' }), 'completed');
});

test('a row already written with the word is read back as partial, not as a failure', () => {
    const rows = [
        { api: 'batch', status: 'partial_completion', ok: false, partial: false, failed: true },
        { api: 'batch', status: 'error', ok: false, partial: false, failed: true },
        { api: 'batch', status: 'completed', ok: true, partial: false, failed: false },
    ];
    const summary = summarizeUsage(rows);
    const batch = summary.apis.find((entry) => entry.api === 'batch');
    assert.equal(batch.calls, 3);
    assert.equal(batch.partial, 1, 'the partial_completion row belongs in the partial column');
    assert.equal(batch.failed, 1, 'a stored failed flag still counts for a row that is not partial');
    assert.equal(batch.ok, 1);
});
