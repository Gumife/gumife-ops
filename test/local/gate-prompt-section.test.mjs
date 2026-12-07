
import { strict as assert } from 'node:assert';
import test from 'node:test';
import { apply } from '../../lib/components/delivery-gate/index.js';
import { clearLiveGate, liveGate } from '../../lib/delivery-gate/live.js';

const usable = () => ({ command: 'bash', usable: true, reason: '' });

/** A row scope with whatever access to the prompt service the case under test needs. */
const row = ({ systemPrompt, inject, thrown = null } = {}) => {
    const seen = { section: null, turnStopping: null, injections: 0, stepped: [] };
    const effect = (fn) => {
        const off = fn();
        if (typeof off === 'function')
            seen.stepped.push(off);
        return () => {};
    };
    const ctx = {
        seen,
        logger: { debug: () => {} },
        get: () => undefined,
        effect,
        on: (name, handler) => {
            if (name === 'agent/turn-stopping')
                seen.turnStopping = handler;
            return () => {};
        },
    };
    if (systemPrompt !== undefined)
        ctx.systemPrompt = systemPrompt;
    if (inject !== undefined)
        ctx.inject = (deps, cb) => {
            seen.injections += 1;
            seen.deps = deps;
            cb(inject);
        };
    if (thrown !== null && systemPrompt !== undefined)
        ctx.systemPrompt = { section: () => { throw thrown; } };
    return ctx;
};

const mount = (ctx) => {
    const records = [];
    apply(ctx, { enabled: true }, { probe: usable, record: (fields) => records.push(fields) });
    return records;
};

test('the section lands on the injected scope, not on the row context', () => {
    const scope = { section: null };
    scope.effect = (fn) => { fn(); return () => {}; };
    scope.systemPrompt = { section: (value) => { scope.section = value; } };
    const records = mount(row({ inject: scope }));
    assert.deepEqual(records, []);
    assert.equal(scope.section?.name, 'delivery-gate');
    assert.equal(scope.section?.order, 42);
    assert.equal(typeof scope.section?.text, 'function');
    clearLiveGate(liveGate());
});

test('a row without a direct prompt service still registers through inject', () => {
    // The live host is this shape: ctx.systemPrompt is absent at mount.
    const scope = { section: null };
    scope.effect = (fn) => { fn(); return () => {}; };
    scope.systemPrompt = { section: (value) => { scope.section = value; } };
    const ctx = row({ inject: scope });
    assert.equal('systemPrompt' in ctx, false);
    mount(ctx);
    assert.equal(ctx.seen.injections, 1);
    assert.deepEqual(ctx.seen.deps, ['systemPrompt']);
    assert.equal(scope.section?.name, 'delivery-gate');
    assert.equal(typeof ctx.seen.turnStopping, 'function');
    clearLiveGate(liveGate());
});

test('a section that throws is recorded and the hook still mounts', () => {
    const scope = { effect: (fn) => { fn(); return () => {}; }, systemPrompt: { section: () => { throw new Error('nope'); } } };
    const ctx = row({ inject: scope });
    const records = mount(ctx);
    assert.deepEqual(records, [{ verdict: 'unavailable', reason: 'prompt-section' }]);
    assert.equal(typeof ctx.seen.turnStopping, 'function');
    clearLiveGate(liveGate());
});

test('a host without inject falls back to the row context', () => {
    const ctx = row({ systemPrompt: { section: (value) => { ctx.seen.section = value; } } });
    assert.equal('inject' in ctx, false);
    const records = mount(ctx);
    assert.deepEqual(records, []);
    assert.equal(ctx.seen.section?.name, 'delivery-gate');
    clearLiveGate(liveGate());
});

test('a host with neither inject nor a prompt service records the miss once', () => {
    const ctx = row();
    const records = mount(ctx);
    assert.deepEqual(records, [{ verdict: 'unavailable', reason: 'prompt-section' }]);
    assert.equal(typeof ctx.seen.turnStopping, 'function');
    clearLiveGate(liveGate());
});

test('an inject that throws falls back instead of unmounting the row', () => {
    const ctx = row({ systemPrompt: { section: (value) => { ctx.seen.section = value; } } });
    ctx.inject = () => { throw new Error('service missing'); };
    const records = mount(ctx);
    assert.deepEqual(records, []);
    assert.equal(ctx.seen.section?.name, 'delivery-gate');
    clearLiveGate(liveGate());
});
