import assert from 'node:assert/strict';
import test from 'node:test';
import { outcomeSchema } from '../../lib/projections/ptc/schema.js';
import { canonicalOutput } from '../../lib/projections/ptc/canonical-schema.js';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';

const schema = outcomeSchema(canonicalOutput('inspect_local_file'));
const branchFor = (outcome) => schema.oneOf.find(branch => {
    const status = branch.properties.status;
    return status.const === outcome.status || (Array.isArray(status.enum) && status.enum.includes(outcome.status));
});
/** The host rejects unknown top-level keys and missing required ones; mirror both here. */
const conforms = (outcome) => {
    const branch = branchFor(outcome);
    assert.ok(branch, 'a branch answers for status ' + outcome.status);
    for (const key of Object.keys(outcome))
        assert.ok(Object.hasOwn(branch.properties, key), 'the ' + outcome.status + ' branch declares ' + key);
    for (const key of branch.required)
        assert.notEqual(outcome[key], undefined, 'the ' + outcome.status + ' branch requires ' + key);
    return outcome;
};
const page = (over) => ({ status: 'completed', complete: false, truncated: false, bytes: 7028, lineCount: 90, total: 90, matched: 90, skipped: 0, failed: 0, changed: 0, omitted: 88, nextOffset: 3, phase: 'verify', revision: 'abc',
    items: [{ path: 'E:/x/AGENTS.md', line: 1, text: '# title' }], ...over });

test('a partial page with a recommendation matches its branch', () => {
    const outcome = toOutcome('inspect_local_file', { path: 'E:/x/AGENTS.md', limit: 2 }, page());
    assert.equal(outcome.status, 'partial');
    assert.equal(typeof outcome.nextAction, 'string');
    conforms(outcome);
});

test('a complete read matches the completed branch', () => {
    const outcome = toOutcome('inspect_local_file', { path: 'E:/x/AGENTS.md', limit: 2 }, page({ complete: true, omitted: 0, nextOffset: 91 }));
    assert.equal(outcome.status, 'completed');
    conforms(outcome);
});

test('a structured failure matches the failure branch', () => {
    const outcome = toOutcome('inspect_local_file', { path: 'E:/x/missing' }, { status: 'error', error: { code: 'NOT_FOUND', message: 'nope', effectState: 'none', retry: 'never' } });
    assert.equal(outcome.status, 'error');
    conforms(outcome);
});

test('the partial branch declares every key a partial outcome may carry', () => {
    const partial = schema.oneOf.find(branch => branch.properties.status.const === 'partial');
    for (const key of ['status', 'data', 'coverage', 'continuation', 'nextAction'])
        assert.ok(Object.hasOwn(partial.properties, key), 'partial declares ' + key);
    assert.equal(partial.additionalProperties, false);
    assert.deepEqual([...partial.required].sort(), ['continuation', 'coverage', 'data', 'status']);
});
