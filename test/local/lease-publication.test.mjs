import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { publicationLeaseError, publicationLeaseState, publicationOwnerLive } from '../../lib/publication/reentry.js';
import { unrecoverableCounterpartRuntime } from '../../lib/publication/replacements.js';
import { restrictedRemedy } from '../../lib/bash-ipc.js';
import { executorUnavailableMessage } from '../../lib/bash-runtime-failure.js';
import { bashFailure } from '../../lib/shells/failure.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name) => readFileSync(path.join(root, 'lib', name), 'utf8');
test('an owner is live only while it holds a fiber and is not unloading', () => {
    assert.equal(publicationOwnerLive({ fiber: { uid: 7, state: 0 } }), true);
    assert.equal(publicationOwnerLive({ fiber: { uid: null, state: 0 } }), false, 'a retained but unloaded fiber accepts no effect');
    assert.equal(publicationOwnerLive({ fiber: { uid: 7, state: 5 } }), false, 'state 5 is FiberState.UNLOADING');
});
test('an unknown lease handle reads as failed, never as settled', () => {
    assert.equal(publicationLeaseState(undefined), 'failed');
    assert.equal(publicationLeaseState(() => { }), 'failed', 'a handle the queue never saw must not look live');
    assert.ok(publicationLeaseError(undefined) instanceof Error, 'a failed lease still carries an error to reject with');
});
test('the reentry queue keeps the four lease states and its cancel reasons', () => {
    const source = read('publication/reentry.js');
    for (const state of ['pending', 'settled', 'cancelled', 'failed'])
        assert.ok(source.includes("'" + state + "'"), 'the ' + state + ' state exists');
    assert.ok(source.includes('Publication root disposed'), 'a disposed root cancels what it owes');
    assert.ok(source.includes('INACTIVE_EFFECT'), 'an effect refused by an unloading fiber is told apart from a real failure');
    assert.ok(source.includes('if (stopped && work.wanted)'), 'a stop cannot silently drop a wanted publication');
    assert.ok(source.includes('!work.undo && !work.running'), 'a stop must not discard exact undo operations owed to the registry');
});
test('the shell layer settles a lease instead of trusting its own flag', () => {
    const source = read('session-shells.js');
    assert.ok(source.includes('publicationLeaseState(dispose)'), 'the publish path asks the lease what happened');
    assert.ok(source.includes("state === 'pending'") && source.includes('publicationReady(dispose)'), 'a deferred registration is waited for, not assumed');
    assert.ok(source.includes("publicationLeaseState(dispose) === 'failed'"), 'a failed lease takes the rejected path instead of looking published');
    assert.ok(source.includes('reject(publicationLeaseError(dispose))'), 'and the rejection carries the lease error, not a bare boolean');
    assert.ok(/if \(entry\.ctx\)\s*clear\(entry\);/.test(source), 'a re-injected tools layer withdraws the previous one first');
    assert.ok(source.includes("type === 'turn/start'"), 'a rejected publication is retried on the next turn');
});
test('the replacement controller refuses to cache a lease it never got', () => {
    const source = read('publication/replacements.js');
    assert.ok(source.includes('const isCurrent = (agent, entry) =>'), 'every mutation checks that its entry is still the live one');
    assert.ok(source.includes('publicationOwnerLive(agent.ctx)'), 'and that the owner can still apply effects');
    assert.ok(source.includes("lease === 'cancelled' || lease === 'failed'") && source.includes('dispose();'), 'a dead lease is disposed, not remembered');
    assert.ok(source.includes("publicationLeaseState(old.dispose) === 'pending'"), 'a still-owed registration is not registered twice');
    assert.ok(source.includes('if (agent.ctx.fiber.uid === null)'), 'a synchronously disposed owner is retired after the action');
    assert.ok(source.includes('for (const agent of entries.keys())') && source.includes('retire(agent)'), 'teardown retires every agent');
});
test('an unrecoverable counterpart failure lifts the official fallback for that agent only', () => {
    const source = read('publication/replacements.js');
    assert.ok(source.includes("'tools/post-execute'"), 'the failure is observed where the model sees it');
    assert.ok(source.includes('broken.latch(exec.agent)'), 'the latch is per agent, not global, and only its first stage warns');
    assert.ok(source.includes("'counterpart-broken'"), 'a broken counterpart keeps the official tool');
    assert.equal(unrecoverableCounterpartRuntime({ error: 'EXECUTOR_UNAVAILABLE: bash-runtime-missing: nope' }), true);
    assert.equal(unrecoverableCounterpartRuntime({ error: 'EXECUTOR_UNAVAILABLE: bash-ipc-mismatch: x' }), true);
    assert.equal(unrecoverableCounterpartRuntime({ error: 'EXECUTOR_UNAVAILABLE: bash-stage-failed: retry' }), false, 'a staging error is repaired by the next call');
    // The real text, not a hand-written stage name: the remedy has to keep its stage segment
    // through the pass-through, or this classifier silently stops working.
    const remedy = restrictedRemedy('C:/Program Files/Git/bin/bash.exe', 'config', 'no verified IPC build');
    assert.ok(remedy.startsWith('EXECUTOR_UNAVAILABLE: bash-runtime-incompatible:'), 'the remedy names its stage');
    assert.equal(unrecoverableCounterpartRuntime({ error: remedy }), true);
    const passed = executorUnavailableMessage(Object.assign(new Error(remedy), { code: 'bash-runtime-incompatible' }));
    assert.equal(passed, remedy, 'the incompatible remedy is passed through unchanged');
    assert.equal(unrecoverableCounterpartRuntime({ error: passed }), true, 'the pass-through keeps the stage segment');
    assert.equal(bashFailure({ status: 'failed', error: remedy }, 'none').code, 'EXECUTOR_UNAVAILABLE', 'the lowercase stage segment does not change the derived code');
    assert.equal(unrecoverableCounterpartRuntime({ error: 'boom' }), false);
    assert.equal(unrecoverableCounterpartRuntime(null), false);
});
