// The fail-open latch (#962) must be able to lift again.
//
// A counterpart that settled with an unrecoverable Bash runtime stage stops hiding the official
// tool for that agent. The latch is per Agent object, and it is reset at a turn boundary — the
// same point where lib/session-shells.js drops its per-generation failure latch (#873), because
// whatever blocked the previous attempt may already be gone. Without that reset one bad stage
// would keep the official tools for the rest of a long session, even after the runtime was
// repaired, and nothing in the log or the ledger would ever say the replacement came back.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { counterpartLatch, unrecoverableCounterpartRuntime } from '../../lib/publication/replacements.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = readFileSync(path.join(root, 'lib', 'publication', 'replacements.js'), 'utf8');
const agent = (id) => ({ id, session: { id } });
test('the first unrecoverable stage latches, its repeat does not warn again', () => {
    const latch = counterpartLatch();
    const a = agent('s1');
    assert.equal(latch.has(a), false);
    assert.equal(latch.latch(a), true, 'the first stage is worth a warning');
    assert.equal(latch.has(a), true);
    assert.equal(latch.latch(a), false, 'a repeated stage must not flood the log');
    assert.equal(latch.has(a), true);
});
test('the latch is per Agent object, not per session id', () => {
    const latch = counterpartLatch();
    const first = agent('s1');
    const second = agent('s1');
    latch.latch(first);
    assert.equal(latch.has(first), true);
    assert.equal(latch.has(second), false, 'one agent never speaks for another');
});
test('a turn boundary resets the latch for the agents it lists', () => {
    const latch = counterpartLatch();
    const a = agent('s1');
    latch.latch(a);
    assert.equal(latch.reset([a]), true, 'a repair at the turn boundary is reported');
    assert.equal(latch.has(a), false);
});
test('a reset with nothing latched reports nothing, so a quiet turn schedules no work', () => {
    const latch = counterpartLatch();
    assert.equal(latch.reset([agent('s1')]), false);
    assert.equal(latch.reset([]), false);
});
test('a reset never reaches an agent it did not list', () => {
    const latch = counterpartLatch();
    const a = agent('s1');
    const b = agent('s2');
    latch.latch(a);
    latch.latch(b);
    assert.equal(latch.reset([a]), true);
    assert.equal(latch.has(b), true, 'a latched agent outside the list keeps its official tools');
});
test('disposal releases the latch and a released agent can latch again', () => {
    const latch = counterpartLatch();
    const a = agent('s1');
    latch.latch(a);
    latch.release(a);
    assert.equal(latch.has(a), false);
    latch.release(a);
    assert.equal(latch.latch(a), true, 'a stage after a release is a new stage');
});
test('the controller resets the latch where the host starts a turn', () => {
    assert.ok(source.includes("event.type === 'turn/start' && broken.reset(entries.keys())"), 'the host turn boundary resets it');
    assert.ok(source.includes("ctx.on('session/event'"), 'and it is read from the event the controller already listens to');
    assert.ok(source.includes("event.type === 'agent-preset/selected'"), 'next to the existing preset reconcile');
    assert.match(source, /else if \(event\.type === 'turn\/start' && broken\.reset\(entries\.keys\(\)\)\)\n\s+defer\(\);/, 'a cleared latch reconciles the surfaces it re-hides');
});
test('the controller owns no private copy of the latch', () => {
    assert.ok(source.includes('const broken = counterpartLatch();'), 'the watchdog is the factory, not an inline WeakSet');
    assert.equal(source.includes('const broken = new WeakSet();'), false, 'an inline WeakSet could never be iterated or reset');
    assert.ok(source.includes('broken.release(agent);'), 'disposal releases it');
    assert.ok(source.includes('!broken.latch(exec.agent)'), 'the warning prints once per latch');
    assert.ok(source.includes("reason: broken.has(activation.agent) ? 'counterpart-broken' : 'gate-closed'"), 'the admission ledger still names the reason');
});
test('the classifier the latch reads stays one-sided about retryable stages', () => {
    assert.equal(unrecoverableCounterpartRuntime({ error: 'EXECUTOR_UNAVAILABLE: bash-runtime-missing: nope' }), true);
    assert.equal(unrecoverableCounterpartRuntime({ error: 'EXECUTOR_UNAVAILABLE: bash-stage-failed: retry' }), false, 'a staging interruption lifts nothing, so it latches nothing');
});
