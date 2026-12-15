// The projection is the one preset source that can be stale but not empty: a failed transition
// leaves it holding the id that was accepted before. The session-data service records the
// selection itself, so it answers first and the projection answers last. The header is never a
// live source (F306): it names the preset the session was created with.
import assert from 'node:assert/strict';
import test from 'node:test';
import { declaredPreset, presetOf } from '../../lib/consumer/identity.js';

const agent = () => ({
    ctx: {},
    session: {
        header: { agentPreset: 'header-value' },
        readonlyView() { return { view: true }; },
    },
});

const ctxOf = (services) => ({ get: (name) => services[name] });

test('the registry composition answers before every other source', () => {
    const seen = [];
    const ctx = ctxOf({
        agentPresets: { composedPreset: () => 'ops-ptc' },
        sessionData: { getState: () => { seen.push('sessionData'); return { value: 'ops-docs', meta: { error: false } }; } },
        sessionProjections: { stateOf: () => 'ptc' },
    });
    assert.equal(presetOf(ctx, agent()), 'ops-ptc');
    assert.deepEqual(seen, [], 'the lower sources are not consulted at all');
});

test('a registry that cannot compose falls through to the recorded selection, not the projection', () => {
    const ctx = ctxOf({
        agentPresets: { composedPreset: () => { throw new Error('collected generation'); } },
        sessionData: { getState: (view, key) => { assert.deepEqual(view, { view: true }); assert.equal(key, 'agentPreset'); return { value: 'ops-ptc', meta: { error: false } }; } },
        sessionProjections: { stateOf: () => 'ptc' },
    });
    assert.equal(presetOf(ctx, agent()), 'ops-ptc', 'the projection holds the previously accepted id');
});

test('a selection the session-data service marked failed is not adopted', () => {
    const ctx = ctxOf({
        sessionData: { getState: () => ({ value: 'ops-ptc', meta: { error: true } }) },
        sessionProjections: { stateOf: () => 'ptc' },
    });
    assert.equal(presetOf(ctx, agent()), 'ptc');
});

test('a host without the session-data service answers from the projection', () => {
    const ctx = ctxOf({ sessionProjections: { stateOf: () => 'ptc' } });
    assert.equal(presetOf(ctx, agent()), 'ptc');
});

test('an empty or non-string session-data value falls through', () => {
    for (const entry of [{ value: '', meta: { error: false } }, { value: 7, meta: { error: false } }, undefined]) {
        const ctx = ctxOf({
            sessionData: { getState: () => entry },
            sessionProjections: { stateOf: () => 'ptc' },
        });
        assert.equal(presetOf(ctx, agent()), 'ptc', JSON.stringify(entry));
    }
});

test('a session with no readable view is never handed to the service', () => {
    let asked = 0;
    const ctx = ctxOf({
        sessionData: { getState: () => { asked += 1; return { value: 'ops-ptc', meta: { error: false } }; } },
        sessionProjections: { stateOf: () => 'ptc' },
    });
    const blind = { ctx: {}, session: { header: { agentPreset: 'header-value' } } };
    assert.equal(presetOf(ctx, blind), 'ptc');
    assert.equal(asked, 0, 'a value read from the wrong view would be worse than falling through');
});

test('the header never decides a mode, and is still available for diagnosis', () => {
    assert.equal(presetOf(ctxOf({}), agent()), undefined);
    assert.equal(declaredPreset(agent()), 'header-value');
});
