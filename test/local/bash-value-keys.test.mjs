/** The host output schema is closed: one extra key voided a whole tool result on 2026-12-12. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { foreignValueKeys, hostForeground } from '../../lib/shells/host-contract.js';

const stream = { text: '', truncated: false, bytesTotal: 0 };

test('a plain foreground value names only schema keys', () => {
    assert.deepEqual(foreignValueKeys({ exitCode: 0, signal: null, stdout: stream, stderr: stream, timedOut: false }), []);
});

test('a note the schema does not name is caught before the host sees it', () => {
    assert.deepEqual(foreignValueKeys({ exitCode: 0, stdout: stream, resident: { path: 'one-shot', reason: 'busy' } }), ['resident']);
});

test('the value hostForeground returns stays inside the schema', () => {
    const value = hostForeground({ exitCode: 3, stdout: stream, stderr: stream, timedOut: false });
    assert.deepEqual(foreignValueKeys(value), []);
    assert.equal(value.kind, 'foreground');
    assert.equal(value.exitCode, 3);
    assert.equal(value.aborted, false);
});

test('a failed command still fits the schema', () => {
    const value = hostForeground({ error: 'spawn ENOENT', stdout: stream, stderr: stream, timedOut: false });
    assert.deepEqual(foreignValueKeys(value), []);
    assert.equal(value.status, 'failed');
    assert.equal(value.exitCode, null);
});
