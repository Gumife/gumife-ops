/**
 * A batch that is still running keeps its host record.
 *
 * The bounded wait is what makes a long batch visible: the tool call returns while the job keeps
 * running, and the host record is the only handle `job_output` has. `monitoredInvoke` removed that
 * record unconditionally, so a running batch disappeared from the job list the moment its call
 * returned. `lib/shells/jobs.js` already refused to remove a running job; this path did not.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// The usage ledger resolves DSH_HOME at call time; keep this test off the live one.
process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'batch-retention-'));
const { monitoredInvoke } = await import('../../lib/execution/monitored.js');

const run = async (view) => {
    const removed = [];
    const jobs = {
        start: () => 'job-1',
        wait: async () => view,
        remove: (id) => { removed.push(id); },
    };
    const ctx = {
        get(name) {
            if (name === 'jobs')
                return jobs;
            if (name === 'tools')
                return { schemas: () => [], get: () => ({}) };
            return undefined;
        },
        logger: { warn() {} },
    };
    const exec = { agent: { session: { id: 'sess-1' }, id: 'agent-1' } };
    const file = path.join(os.tmpdir(), 'worker.py');
    await monitoredInvoke(ctx, file, 'batch', { operations: [] }, exec, new AbortController(), undefined);
    return removed;
};

test('a batch still running after the bounded wait keeps its record', async () => {
    assert.deepEqual(await run({ status: 'running' }), []);
});

test('a stopping batch keeps its record too', async () => {
    assert.deepEqual(await run({ status: 'stopping' }), []);
});

test('a settled batch is removed', async () => {
    assert.deepEqual(await run({ status: 'completed' }), ['job-1']);
});

test('a host that answers wait with no view keeps the old behaviour', async () => {
    assert.deepEqual(await run(undefined), ['job-1']);
});
