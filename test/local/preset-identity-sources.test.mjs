// The projection is the one preset source that can be stale but not empty: a failed transition
// leaves it holding the id that was accepted before. The session-data service records the
// selection itself, so it answers first and the projection answers last. The header is never a
// live source (F306): it names the preset the session was created with.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { declaredPreset, presetOf } from '../../lib/consumer/identity.js';
import { readPresetSource } from '../../lib/presets/preset-source.js';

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

const recorded = () => { const lines = []; return { lines, logger: { debug: (line) => lines.push(line) } }; };


test('the answer is recorded where doctor can read it', () => {
    // The logger is the natural place for this and this host persists none of it, so the wiring
    // itself is the thing worth pinning: a session with an id must leave a record behind.
    const root = mkdtempSync(join(tmpdir(), 'ops-preset-wire-'));
    const previous = process.env.DSH_HOME;
    process.env.DSH_HOME = root;
    try {
        const ctx = { get: (name) => ({ agentPresets: { composedPreset: () => 'ops-ptc' } })[name] };
        const target = { ctx: {}, session: { id: 'session-wire', readonlyView() { return {}; } } };
        assert.equal(presetOf(ctx, target), 'ops-ptc');
        assert.equal(readPresetSource(process.env).sessions['session-wire'].source, 'agentPresets');
    }
    finally {
        if (previous === undefined)
            delete process.env.DSH_HOME;
        else
            process.env.DSH_HOME = previous;
        rmSync(root, { recursive: true, force: true });
    }
});
test('the answer names the source that gave it, once per session', () => {
    const { lines, logger } = recorded();
    const ctx = { get: (name) => ({ agentPresets: { composedPreset: () => 'ops-ptc' } })[name], logger };
    const target = agent();
    presetOf(ctx, target);
    presetOf(ctx, target);
    assert.deepEqual(lines, ['dsh-ops: preset identity answered by agentPresets'], 'a hot predicate speaks once');
    presetOf(ctx, agent());
    assert.equal(lines.length, 2, 'another session is another answer to report');
});

test('a fallback reports the source that actually answered', () => {
    const { lines, logger } = recorded();
    const ctx = {
        get: (name) => ({
            agentPresets: { composedPreset: () => { throw new Error('collected generation'); } },
            sessionData: { getState: () => ({ value: 'ops-ptc', meta: { error: false } }) },
            sessionProjections: { stateOf: () => 'ptc' },
        })[name],
        logger,
    };
    assert.equal(presetOf(ctx, agent()), 'ops-ptc');
    assert.deepEqual(lines, ['dsh-ops: preset identity answered by sessionData']);
});

test('no live source is reported as its own answer, not as silence', () => {
    const { lines, logger } = recorded();
    const ctx = { get: () => undefined, logger };
    assert.equal(presetOf(ctx, agent()), undefined);
    assert.deepEqual(lines, ['dsh-ops: preset identity answered by none']);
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
