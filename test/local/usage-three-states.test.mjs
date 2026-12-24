/** Three states, not two: a paged result is a success with a next step, and the raw ledger says so. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { outcomeFailure, outcomeFlags, readUsage, recordUsage, summarizeUsage, usagePath } from '../../lib/kernel/tool-usage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const rows = [
    { api: 'inspect_local_file', status: 'completed', ok: true, partial: false, failed: false, ms: 20 },
    { api: 'inspect_local_file', status: 'partial', ok: false, partial: true, failed: false, ms: 18 },
    { api: 'inspect_local_file', status: 'partial', ok: false, partial: true, failed: false, ms: 19 },
    { api: 'inspect_local_file', status: 'error', ok: false, partial: false, failed: true, ms: 1 },
];

test('a failed call records the code and phase it died with', () => {
    const failure = { status: 'error', error: { code: 'NOT_FOUND', phase: 'preflight', message: 'no such file' } };
    assert.deepEqual(outcomeFailure(failure), { code: 'NOT_FOUND', phase: 'preflight' });
    assert.deepEqual(outcomeFailure({ status: 'completed', matched: 3 }), {}, 'a success names no failure');
    assert.deepEqual(outcomeFailure({ status: 'partial', error: { code: 'RESULT_PARTIAL' } }), { code: 'RESULT_PARTIAL' }, 'a partial may still name one');
    assert.deepEqual(outcomeFailure(undefined), {});
});

test('a recorded failure line carries its code, and the summary counts it', () => {
    const home = mkdtempSync(path.join(tmpdir(), 'ops-usage-codes-'));
    recordUsage({ api: 'glob', status: 'error', ok: false, partial: false, failed: true, ms: 5, ...outcomeFailure({ status: 'error', error: { code: 'INVALID_ARGUMENT', phase: 'preflight' } }) }, { home });
    recordUsage({ api: 'glob', status: 'error', ok: false, partial: false, failed: true, ms: 5, ...outcomeFailure({ status: 'error', error: { code: 'INVALID_ARGUMENT', phase: 'preflight' } }) }, { home });
    recordUsage({ api: 'glob', status: 'completed', ok: true, partial: false, failed: false, ms: 5 }, { home });
    const written = readUsage(usagePath(home));
    assert.deepEqual(written.filter(row => row.status === 'error').map(row => row.code), ['INVALID_ARGUMENT', 'INVALID_ARGUMENT']);
    assert.equal(written[2].code, undefined, 'a success writes no code field at all');
    const summary = summarizeUsage(written).apis[0];
    assert.deepEqual(summary.codes, { INVALID_ARGUMENT: 2 });
});
test('a paged call is not a failure', () => {
    const summary = summarizeUsage(rows);
    const row = summary.apis[0];
    assert.equal(row.calls, 4);
    assert.equal(row.ok, 1);
    assert.equal(row.partial, 2);
    assert.equal(row.failed, 1);
    assert.deepEqual(row.statuses, { completed: 1, partial: 2, error: 1 });
});

test('rows written before the third field existed keep their meaning', () => {
    const legacy = [
        { api: 'grep', status: 'partial', ok: false, partial: true },
        { api: 'grep', status: 'completed', ok: true },
        { api: 'grep', status: 'error', ok: false },
    ];
    const row = summarizeUsage(legacy).apis[0];
    assert.equal(row.ok, 1);
    assert.equal(row.partial, 1);
    assert.equal(row.failed, 1);
});

test('an explicit failure flag wins over a stale ok flag', () => {
    const row = summarizeUsage([{ api: 'write_file', status: 'error', ok: true, failed: true }]).apis[0];
    assert.equal(row.failed, 1);
    assert.equal(row.ok, 0);
});

test('the ledger round-trips the new field', () => {
    const home = mkdtempSync(path.join(tmpdir(), 'ops-usage-'));
    const file = usagePath(home);
    recordUsage({ api: 'stat', status: 'partial', ok: false, partial: true, failed: false, ms: 3 }, { home });
    const read = readUsage(file);
    assert.equal(read.length, 1);
    assert.equal(read[0].failed, false);
    assert.equal(read[0].partial, true);
});

test('both write sites record the third state', () => {
    for (const source of ['lib/execution/files.js', 'lib/execution/monitored.js']) {
        const body = readFileSync(path.join(ROOT, source), 'utf8');
        assert.match(body, /outcomeFlags\(status\)/u, source + ' must take the verdict from outcomeFlags, not spell it');
    }
});
test('the verdict for one status lives in one place', () => {
    assert.deepEqual(outcomeFlags('completed'), { ok: true, partial: false, failed: false });
    assert.deepEqual(outcomeFlags('partial'), { ok: false, partial: true, failed: false });
    assert.deepEqual(outcomeFlags('planned'), { ok: true, partial: false, failed: false });
    assert.deepEqual(outcomeFlags('error'), { ok: false, partial: false, failed: true });
    assert.deepEqual(outcomeFlags(undefined), { ok: false, partial: false, failed: true });
});

test('a planned dry run is a completed call, not a failure', () => {
    // PTC's outcome and the TUI both treat `planned` as success; the summary used to read it as
    // "not completed, therefore failed" and put dry runs in the fail column.
    const summary = summarizeUsage([
        { api: 'batch', status: 'planned', ok: false, partial: false, ms: 500 },
        { api: 'batch', status: 'error', ok: false, partial: false, failed: true, ms: 1 },
    ]).apis[0];
    assert.equal(summary.ok, 1, 'the dry run counts as a success');
    assert.equal(summary.failed, 1, 'the real failure still counts');
    assert.equal(summary.statuses.planned, 1, 'its own status stays visible');
});

test('a row written before `ok` existed is read from its own status', () => {
    // Only `status` is present, which is what the ledger held before the flags were added. The
    // summary derived failure from the missing flag and put a finished call in the fail column,
    // contradicting this module's own rule that `completed` is a success.
    const legacy = summarizeUsage([
        { api: 'grep', status: 'completed', ms: 3 },
        { api: 'grep', status: 'partial_completion', ms: 1 },
        { api: 'grep', status: 'rejected', ms: 1 },
    ]).apis[0];
    assert.equal(legacy.ok, 1, 'a completed row with no `ok` flag is a success');
    assert.equal(legacy.partial, 1, 'partial_completion still reads as partial');
    assert.equal(legacy.failed, 1, 'a rejected row is still a failure');
    assert.equal(legacy.calls, 3);
});

test('an explicit failed flag still wins over a completed status', () => {
    const summary = summarizeUsage([{ api: 'x', status: 'completed', ok: true, failed: true }]).apis[0];
    assert.equal(summary.failed, 1, 'the stored flag is not second-guessed');
});

