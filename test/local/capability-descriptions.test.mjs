// The same description text is published under both presentations: PTC names the tools
// `grep`/`batch`/`result`, native names them `ops_*`. A sentence that hard-codes one alias is
// therefore wrong in the other mode, and one of them sent the caller to a paging call the
// result tool refuses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAPABILITIES } from '../../lib/capabilities/registry.js';

const descriptions = () => CAPABILITIES.map((entry) => ({ name: entry.rawName, text: String(entry.description ?? '') }));

test('no description names another tool by a mode-specific alias', () => {
    const offenders = descriptions().filter(({ text }) => /\bops_[a-z_]+\b/.test(text)).map(({ name }) => name);
    assert.deepEqual(offenders, [], 'name the tool by its role (the batch tool), not by one mode\'s alias');
});

test('the batch and result descriptions agree that a detailsRef is pageable', () => {
    // The worker pages a job audit: Store::validate_id accepts a j- prefix around a full UUID and
    // results::run reads the job, refusing only release. Both descriptions used to claim the
    // opposite, which sent callers away from rows that answer them.
    const batch = descriptions().find((entry) => entry.name === 'batch').text;
    const result = descriptions().find((entry) => entry.name === 'result').text;
    assert.match(batch, /the result tool pages with action="page"/);
    assert.equal(/cannot page/.test(batch), false, 'a job audit is a paging target');
    assert.match(result, /detailsRef is a job audit id and pages like any reference/);
    assert.equal(/not a pageable reference/.test(result), false, 'a job audit is pageable');
});