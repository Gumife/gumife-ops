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

test('the batch and result descriptions agree that a detailsRef is not pageable', () => {
    const batch = descriptions().find((entry) => entry.name === 'batch').text;
    const result = descriptions().find((entry) => entry.name === 'result').text;
    assert.match(batch, /cannot page it/);
    assert.equal(/Page detailsRef/.test(batch), false, 'the job id is not a paging target');
    assert.match(result, /detailsRef is a job id, not a pageable reference/);
    assert.equal(/paging detailsRef/.test(result), false, 'nothing can page a job id');
});