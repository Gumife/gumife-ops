/** Three states, not two: a paged result is a success with a next step, and the raw ledger says so. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readUsage, recordUsage, summarizeUsage, usagePath } from '../../lib/kernel/tool-usage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const rows = [
    { api: 'inspect_local_file', status: 'completed', ok: true, partial: false, failed: false, ms: 20 },
    { api: 'inspect_local_file', status: 'partial', ok: false, partial: true, failed: false, ms: 18 },
    { api: 'inspect_local_file', status: 'partial', ok: false, partial: true, failed: false, ms: 19 },
    { api: 'inspect_local_file', status: 'error', ok: false, partial: false, failed: true, ms: 1 },
];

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
        assert.match(body, /failed: status !== 'completed' && status !== 'partial'/u, source + ' must say when a call failed');
    }
});
