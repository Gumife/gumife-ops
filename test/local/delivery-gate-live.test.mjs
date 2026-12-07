import { strict as assert } from 'node:assert';
import { apply } from '../../lib/components/delivery-gate/index.js';
import {
    adoptLiveGate, clearLiveGate, createLiveGate, hotGateChange, installLiveGate, liveGate,
} from '../../lib/delivery-gate/live.js';
import { createHotRowHook } from '../../lib/settings/hot-row.js';
import { hostConfig } from '../../lib/settings/merged.js';

const checks = [];
const check = (name, fn) => { checks.push({ name, fn }); };

const usable = (command) => ({ command, usable: true, reason: '' });
const unusable = (reason) => ({ command: '', usable: false, reason });
const probeUsable = ({ shell }) => usable(shell.trim() === '' ? 'bash' : shell.trim());
const probeMissing = () => unusable('no bash found');

/** A row view in the shape the settings descriptor produces. */
const row = (section, extra = {}) => ({ global: { bash: true }, 'delivery-gate': section, ...extra });

// --- live section -----------------------------------------------------------
check('a fresh gate carries the resolved section and a usable shell', () => {
    const gate = createLiveGate({ enabled: true, maxRounds: 2 }, probeUsable);
    const current = gate.current();
    assert.equal(current.config.enabled, true);
    assert.equal(current.config.maxRounds, 2);
    assert.equal(current.shell.command, 'bash');
});
check('adopting a value key replaces it in place', () => {
    const gate = createLiveGate({ enabled: true, maxRounds: 2 }, probeUsable);
    const result = gate.adopt({ enabled: true, maxRounds: 5, tailChars: 400 });
    assert.deepEqual(result, { ok: true });
    assert.equal(gate.current().config.maxRounds, 5);
    assert.equal(gate.current().config.tailChars, 400);
});
check('a rejected section leaves the armed values untouched', () => {
    const gate = createLiveGate({ enabled: true, maxRounds: 2 }, probeUsable);
    const before = gate.current();
    assert.equal(gate.adopt({ enabled: true, maxRounds: 99 }).ok, false);
    assert.equal(gate.adopt({ enabled: 'yes' }).ok, false);
    assert.equal(gate.adopt({ enabled: true, nonsense: 1 }).ok, false);
    assert.deepEqual(gate.current(), before);
});
check('turning the section off is a remount, not an adoption', () => {
    const gate = createLiveGate({ enabled: true }, probeUsable);
    const result = gate.adopt({ enabled: false });
    assert.equal(result.ok, false);
    assert.match(result.reason, /remount/);
    assert.equal(gate.current().config.enabled, true);
});
check('an unusable shell is refused and the old shell stays', () => {
    let next = 'C:/still/bash.exe';
    const gate = createLiveGate({ enabled: true, shell: 'C:/old/bash.exe' }, ({ shell }) => usable(shell || 'bash'));
    assert.equal(gate.current().shell.command, 'C:/old/bash.exe');
    next = '';
    const refusing = createLiveGate({ enabled: true }, probeMissing);
    const before = refusing.current();
    assert.equal(refusing.adopt({ enabled: true, shell: 'C:/new/bash.exe' }).ok, false);
    assert.deepEqual(refusing.current(), before);
});
check('only a mounted gate is adoptable', () => {
    clearLiveGate(liveGate());
    assert.equal(adoptLiveGate({ enabled: true }).ok, false);
    const gate = installLiveGate({ enabled: true }, probeUsable);
    assert.equal(liveGate(), gate);
    assert.deepEqual(adoptLiveGate({ enabled: true, maxRounds: 1 }), { ok: true });
    assert.equal(gate.current().config.maxRounds, 1);
    clearLiveGate(gate);
    assert.equal(adoptLiveGate({ enabled: true }).ok, false);
});
check('replacing the armed gate does not let the old one clear the new one', () => {
    const first = installLiveGate({ enabled: true }, probeUsable);
    const second = installLiveGate({ enabled: true }, probeUsable);
    clearLiveGate(first);
    assert.equal(liveGate(), second);
    clearLiveGate(second);
    assert.equal(liveGate(), null);
});

// --- change classification --------------------------------------------------
check('a save that only moves hot keys is adoptable', () => {
    const before = row({ enabled: true, maxRounds: 2 });
    for (const key of ['maxRounds', 'shell', 'timeoutMs', 'minGapMs', 'tailChars', 'scripts']) {
        const after = row({ enabled: true, maxRounds: 2, [key]: key === 'scripts' ? ['verify.ps1'] : (key === 'shell' ? 'C:/bash.exe' : 7) });
        assert.equal(hotGateChange(before, after), true, key);
    }
});
check('a structural or foreign change keeps the reload', () => {
    const before = row({ enabled: true, maxRounds: 2 });
    assert.equal(hotGateChange(before, row({ enabled: false, maxRounds: 2 })), false);
    assert.equal(hotGateChange(before, row({ enabled: true, maxRounds: 2 }, { panel: { enabled: true } })), false);
    assert.equal(hotGateChange(row({ enabled: true }, { global: { bash: true } }), row({ enabled: true }, { global: { bash: false } })), false);
    assert.equal(hotGateChange(before, undefined), false);
    assert.equal(hotGateChange(before, 'nope'), false);
});
check('the row shape the Loader actually hands over stays hot', () => {
    // `hostConfig` is what the descriptor validates a save into, so this compares
    // the real shapes instead of hand-built ones.
    const before = hostConfig({ 'delivery-gate': { enabled: true, maxRounds: 2 } });
    const after = hostConfig({ 'delivery-gate': { enabled: true, maxRounds: 4, shell: '' } });
    assert.equal(hotGateChange(before, after), true);
    assert.equal(hotGateChange(before, hostConfig({ 'delivery-gate': { enabled: false, maxRounds: 2 } })), false);
    assert.equal(hotGateChange(before, hostConfig({ 'delivery-gate': { enabled: true, maxRounds: 2 }, panel: { enabled: true } })), false);
    // The saved section is adoptable as-is, with no unwrapping between the two.
    const gate = createLiveGate(before['delivery-gate'], probeUsable);
    assert.deepEqual(gate.adopt(after['delivery-gate']), { ok: true });
    assert.equal(gate.current().config.maxRounds, 4);
});
check('key order does not fake a difference', () => {
    const before = { global: { bash: true, hidePwsh: false }, 'delivery-gate': { enabled: true, maxRounds: 2 } };
    const after = { 'delivery-gate': { maxRounds: 3, enabled: true }, global: { hidePwsh: false, bash: true } };
    assert.equal(hotGateChange(before, after), true);
});

// --- the row hook -----------------------------------------------------------
check('a hot save stops the chain and records the row', () => {
    const seen = [];
    const hook = createHotRowHook({
        isHot: () => true,
        adopt: () => ({ ok: true }),
        accept: (next) => seen.push(next),
        log: (message) => seen.push(message),
    });
    let proceeded = 0;
    const next = { 'delivery-gate': { enabled: true, maxRounds: 4 } };
    const result = hook(next, () => { proceeded += 1; });
    assert.equal(proceeded, 0);
    assert.equal(typeof result.then, 'function');
    assert.equal(seen[0], next);
});
check('every refusal falls back to the reload', () => {
    const cases = [
        { isHot: () => false, adopt: () => ({ ok: true }) },
        { isHot: () => true, adopt: () => ({ ok: false, reason: 'the gate is not armed' }) },
        { isHot: () => true, adopt: () => undefined },
        { isHot: () => { throw new Error('boom'); }, adopt: () => ({ ok: true }) },
        { isHot: () => true, adopt: () => { throw new Error('boom'); } },
    ];
    for (const options of cases) {
        const accepted = [];
        const hook = createHotRowHook({ ...options, accept: (next) => accepted.push(next), log: () => {} });
        let proceeded = 0;
        const result = hook({}, () => { proceeded += 1; });
        assert.equal(proceeded, 1);
        assert.equal(result === undefined || typeof result === 'object', true);
        assert.equal(accepted.length, 0);
    }
});
check('a failing accept and a failing logger still end up reloading or adopting cleanly', () => {
    const broken = createHotRowHook({
        isHot: () => true,
        adopt: () => ({ ok: true }),
        accept: () => { throw new Error('accept failed'); },
        log: () => { throw new Error('log failed'); },
    });
    let proceeded = 0;
    broken({}, () => { proceeded += 1; });
    assert.equal(proceeded, 1);
    const noisy = createHotRowHook({
        isHot: () => true,
        adopt: () => ({ ok: true }),
        accept: () => {},
        log: () => { throw new Error('log failed'); },
    });
    let proceeded2 = 0;
    const result = noisy({}, () => { proceeded2 += 1; });
    assert.equal(proceeded2, 0);
    assert.equal(typeof result.then, 'function');
});
check('a chain without proceed is left alone', () => {
    const hook = createHotRowHook({ isHot: () => true, adopt: () => ({ ok: true }), accept: () => { throw new Error('should not run'); } });
    assert.equal(hook({}), undefined);
});

// --- component wiring -------------------------------------------------------
function fakeCtx() {
    const registered = { section: null, turnStopping: null };
    const cleanups = [];
    const effect = (fn) => { const off = fn(); if (typeof off === 'function') cleanups.push(off); return () => {}; };
    const systemPrompt = { section: (value) => { registered.section = value; } };
    const ctx = {
        registered, cleanups,
        logger: { debug: () => {} },
        get: () => undefined,
        systemPrompt,
        effect,
        on: (name, handler) => { if (name === 'agent/turn-stopping') registered.turnStopping = handler; return () => {}; },
    };
    // The real row reaches the prompt service through inject, so the fake does too.
    ctx.inject = (deps, cb) => { cb({ systemPrompt, effect }); };
    return ctx;
}
check('a mounted row installs the gate, and disposal clears it', async () => {
    const ctx = fakeCtx();
    apply(ctx, { enabled: true }, { probe: probeUsable });
    assert.equal(liveGate() !== null, true);
    assert.equal(typeof ctx.registered.section.text, 'function');
    assert.equal(typeof ctx.registered.turnStopping, 'function');
    // The listener reads the live values on every turn, so an adoption is visible.
    assert.deepEqual(adoptLiveGate({ enabled: true, maxRounds: 1 }), { ok: true });
    assert.equal(liveGate().current().config.maxRounds, 1);
    for (const off of ctx.cleanups) off();
    assert.equal(liveGate(), null);
});
check('an unarmed row refuses adoption', () => {
    clearLiveGate(liveGate());
    const off = fakeCtx();
    apply(off, { enabled: false }, { probe: probeUsable });
    assert.equal(liveGate(), null);
    assert.equal(adoptLiveGate({ enabled: true }).ok, false);
    const missing = fakeCtx();
    apply(missing, { enabled: true }, { probe: probeMissing });
    assert.equal(liveGate(), null);
    assert.equal(adoptLiveGate({ enabled: true }).ok, false);
});

let failed = 0;
for (const { name, fn } of checks) {
    try {
        await fn();
        console.log('ok   ' + name);
    }
    catch (error) {
        failed += 1;
        console.log('FAIL ' + name + '\n     ' + (error instanceof Error ? error.message : String(error)));
    }
}
console.log(failed === 0 ? `${checks.length} passed` : `${failed} of ${checks.length} failed`);
if (failed > 0) process.exitCode = 1;
