/** A call that only read must not be reported as possibly written.
 *
 * The failure paths in `lib/execution/jobs.js` pick their wording from this answer.
 * Before it was named, a failed `batch plan` -- which computes revisions and applies
 * nothing -- told the model its effects were unknown, and the model re-verified work
 * that never happened.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { callMutates } from '../../lib/execution/call-effects.js';

test('a plan computes revisions and applies nothing', () => {
    assert.equal(callMutates('batch', { action: 'plan' }), false);
    assert.equal(callMutates('batch', { action: 'run' }), true);
});

test('serving an existing page writes nothing; putting or releasing one does', () => {
    assert.equal(callMutates('result', { action: 'page' }), false);
    assert.equal(callMutates('result', { action: 'put' }), true);
    assert.equal(callMutates('result', { action: 'release' }), true);
});

test('every file mutation mutates', () => {
    for (const tool of ['write_file', 'edit_file', 'copy', 'move', 'remove'])
        assert.equal(callMutates(tool, {}), true, tool);
});

test('a dry run computes the replacement and writes nothing', () => {
    for (const tool of ['write_file', 'edit_file', 'replace'])
        assert.equal(callMutates(tool, { dryRun: true }), false, tool);
    assert.equal(callMutates('write_file', { dryRun: false }), true);
    // The wire name is camelCase; the snake_case spelling is an unknown field to the
    // worker's `deny_unknown_fields`, so it cannot turn a real write into a dry run.
    assert.equal(callMutates('write_file', { dry_run: true }), true);
});

test('a tool without a dry run stays mutating when handed one', () => {
    for (const tool of ['copy', 'move', 'remove'])
        assert.equal(callMutates(tool, { dryRun: true }), true, tool);
});

test('a missing shape is never called safe', () => {
    assert.equal(callMutates('batch', undefined), true);
    assert.equal(callMutates('batch', {}), true);
    assert.equal(callMutates('result', undefined), true);
    assert.equal(callMutates('result', {}), true);
    assert.equal(callMutates('unknown_tool', { action: 'plan' }), true);
});
