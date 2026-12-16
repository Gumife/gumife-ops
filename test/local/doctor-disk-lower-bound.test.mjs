// `doctor` is the line an operator reads every turn; `disk status` is the command they run
// when it looks wrong. The two must agree about whether a number is a total or a lower bound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diskSummary } from '../../lib/cli/doctor.js';

const report = (resources, totals = {}) => ({
    totals: { bytes: 1024, files: 3, reclaimableBytes: 0, ...totals },
    resources,
});

test('a walk that hit its cap says the numbers are a lower bound', () => {
    const text = diskSummary(report([
        { id: 'R8', truncated: true, count: 1, bytes: 315371878, files: 4782 },
        { id: 'R9', truncated: false, count: 1, bytes: 935159839, files: 277 },
    ]));
    assert.match(text, /lower bound: 1 walk hit the entry cap/);
    assert.equal(text.includes('2 walk'), false, 'one truncated row is one walk');
});

test('an untruncated report reads exactly as it did before', () => {
    assert.equal(diskSummary(report([{ id: 'R8', truncated: false, count: 1 }])), '1.0 kB in 3 files, 0 B reclaimable');
    assert.equal(diskSummary(undefined), '0 B in 0 files, 0 B reclaimable');
});

test('a truncated row that measured nothing is not a lower bound', () => {
    // A row with count 0 walks nothing; calling that truncated would put a caveat on every
    // report that has a directory which does not exist yet.
    const text = diskSummary(report([{ id: 'R10', truncated: true, count: 0 }]));
    assert.equal(text.includes('lower bound'), false, text);
});
test('a row that skipped entries without hitting the cap is also a lower bound', () => {
    // The depth budget and an unreadable directory leave entries out without setting
    // `truncated`; a summary that only asks about the cap calls those rows totals.
    const text = diskSummary(report([{ id: 'R9', truncated: false, count: 1, skippedCount: 4 }]));
    assert.match(text, /lower bound: 1 walk skipped some entries/);
});

test('both causes are named when both happened', () => {
    const text = diskSummary(report([
        { id: 'R8', truncated: true, count: 1, skippedCount: 1 },
        { id: 'R9', truncated: false, count: 1, skippedCount: 4 },
    ]));
    assert.match(text, /lower bound: 1 walk hit the entry cap; 1 walk skipped some entries/);
});