// The worker distinguishes `none` from a named budget. Collapsing `none` into `output-budget`
// told the caller a budget fired when its own row limit did: a 5-row hex read of a 12,698-byte
// file reported `truncatedBy: output-budget` with 80 bytes returned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';

const truncated = (truncatedBy) => ({ status: 'completed', truncated: true, omitted: 10, nextOffset: 6, items: [], matched: 1, ...(truncatedBy === undefined ? {} : { truncatedBy }) });
const coverageOf = (truncatedBy) => toOutcome('inspect_local_file', {}, truncated(truncatedBy), undefined)?.coverage ?? {};

test('an unnamed truncation is reported without a cause', () => {
    for (const value of ['none', undefined]) {
        const coverage = coverageOf(value);
        assert.equal('truncatedBy' in coverage, false, 'truncatedBy=' + String(value) + ' -> ' + JSON.stringify(coverage));
        assert.equal(coverage.isComplete, false);
    }
});

test('a named cause survives, including the time spelling', () => {
    assert.equal(coverageOf('row-limit').truncatedBy, 'row-limit');
    assert.equal(coverageOf('scan-budget').truncatedBy, 'scan-budget');
    assert.equal(coverageOf('output-budget').truncatedBy, 'output-budget');
    assert.equal(coverageOf('time').truncatedBy, 'time-limit');
});