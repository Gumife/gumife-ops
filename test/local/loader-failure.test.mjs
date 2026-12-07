import test from 'node:test';
import assert from 'node:assert/strict';
import { sdkDefinition } from '../../lib/projections/ptc/loader.js';

const failing = (error) => sdkDefinition(['grep'], async () => { throw error; });

// The loader is the only place that can report a broken SDK selection, so the reason has to
// survive the wrapper: "SDK selection is unavailable" alone is not a diagnosis (F119).
test('a throwing loader keeps the original cause in the message', async () => {
    const outcome = await failing(new Error('scope tables are missing')).execute({ tools: ['grep'] }, {});
    assert.equal(outcome.status, 'unknown');
    assert.equal(outcome.error.code, 'EXECUTOR_UNAVAILABLE');
    assert.match(outcome.error.message, /scope tables are missing/);
});

test('the failure does not claim the effect was none', async () => {
    const outcome = await failing(new Error('boom')).execute({ tools: ['grep'] }, {});
    assert.equal(outcome.error.effectState, 'unknown');
    assert.doesNotMatch(outcome.error.message, /no file operation ran/);
});

test('an unknown effect withdraws the permission to replay blindly', async () => {
    const outcome = await failing(new Error('boom')).execute({ tools: ['grep'] }, {});
    assert.equal(outcome.error.retry, 'never');
    assert.match(outcome.error.nextAction, /Verify the current state with a read/);
});

test('a non-Error throw is reported, not swallowed', async () => {
    const outcome = await failing('the loader rejected a string').execute({ tools: ['grep'] }, {});
    assert.match(outcome.error.message, /the loader rejected a string/);
});

test('a long cause is clipped so one failure cannot flood the result', async () => {
    const outcome = await failing(new Error('x'.repeat(2000))).execute({ tools: ['grep'] }, {});
    assert.ok(outcome.error.message.length < 700, 'the cause is bounded');
    assert.match(outcome.error.message, /\u2026|…/u);
});

test('a successful selection is still published as a plain receipt', async () => {
    const def = sdkDefinition(['grep'], async () => ({ status: 'completed', tools: ['grep'], nextTurn: true }));
    const outcome = await def.execute({ tools: ['grep'] }, {});
    assert.equal(outcome.status, 'completed');
    assert.equal('error' in outcome, false);
    assert.deepEqual(outcome.data.tools, ['grep']);
});

test('the wrapper never rethrows', async () => {
    const def = failing(new TypeError('unexpected'));
    await assert.doesNotReject(() => def.execute({ tools: ['grep'] }, {}));
});
