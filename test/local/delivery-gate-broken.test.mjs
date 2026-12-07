import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { acceptanceBroken } from '../../lib/delivery-gate/gate.js';
import { resolveDeliveryGateConfig } from '../../lib/delivery-gate/config.js';
import { onTurnStopping } from '../../lib/components/delivery-gate/index.js';

const workdir = mkdtempSync(join(tmpdir(), 'dsh-ops-gate-broken-'));
writeFileSync(join(workdir, 'verify.sh'), 'exit 0');
const config = resolveDeliveryGateConfig({ enabled: true, scripts: ['verify.sh'], maxRounds: 2, minGapMs: 0 });
const ctx = () => { const messages = []; return { messages, logger: { debug: (line) => messages.push(line) }, get: () => undefined }; };
const agent = (id) => ({ session: { id, cwd: workdir }, steer: () => { throw new Error('a broken instrument must not steer'); } });
const state = () => { const map = new Map(); return { map, remember: (key, value) => map.set(key, value) }; };

test('a timeout and a missing interpreter are broken instruments, a failing check is not', () => {
    assert.equal(acceptanceBroken({ code: null, timedOut: true }), true);
    assert.equal(acceptanceBroken({ code: 127, timedOut: false }), true);
    assert.equal(acceptanceBroken({ code: 127, timedOut: true }), true);
    assert.equal(acceptanceBroken({ code: 1, timedOut: false }), false);
    assert.equal(acceptanceBroken({ code: 0, timedOut: false }), false);
});

test('a broken run is recorded, reported, and never steered', async () => {
    const store = state();
    const log = ctx();
    await onTurnStopping(log, config, store.map, store.remember, { agent: agent('s1'), signal: { aborted: false }, turn: 1 }, async () => ({ ok: false, broken: true, code: 127, out: 'verify.sh: bash: not found', seconds: 0.01, timedOut: false }));
    const record = store.map.get('s1');
    assert.equal(record.rounds, 0, 'a broken instrument spends no re-steer budget');
    assert.equal(record.last.broken, true);
    assert.equal(record.last.code, 127);
    assert.ok(log.messages.some(line => line.includes('BROKEN')), 'the log says the instrument failed');
});

test('repeated broken runs never exhaust the budget', async () => {
    const store = state();
    const log = ctx();
    for (const turn of [1, 2, 3, 4])
        await onTurnStopping(log, config, store.map, store.remember, { agent: agent('s2'), signal: { aborted: false }, turn }, async () => ({ ok: false, broken: true, code: null, out: 'timed out', seconds: 30, timedOut: true }));
    assert.equal(store.map.get('s2').rounds, 0);
});

test('a real failure after a broken run is still steered once', async () => {
    const store = state();
    const log = ctx();
    const target = agent('s3');
    let steers = 0;
    target.steer = () => { steers += 1; };
    await onTurnStopping(log, config, store.map, store.remember, { agent: target, signal: { aborted: false }, turn: 1 }, async () => ({ ok: false, broken: true, code: 127, out: 'missing', seconds: 0, timedOut: false }));
    await onTurnStopping(log, config, store.map, store.remember, { agent: target, signal: { aborted: false }, turn: 2 }, async () => ({ ok: false, broken: false, code: 1, out: 'a check failed', seconds: 1, timedOut: false }));
    assert.equal(steers, 1, 'the real failure still reaches the model');
    assert.equal(store.map.get('s3').rounds, 1);
});

test('a pass after a broken run resets the budget', async () => {
    const store = state();
    const log = ctx();
    await onTurnStopping(log, config, store.map, store.remember, { agent: agent('s4'), signal: { aborted: false }, turn: 1 }, async () => ({ ok: false, broken: true, code: 127, out: 'missing', seconds: 0, timedOut: false }));
    await onTurnStopping(log, config, store.map, store.remember, { agent: agent('s4'), signal: { aborted: false }, turn: 2 }, async () => ({ ok: true, broken: false, code: 0, out: '', seconds: 1, timedOut: false }));
    assert.equal(store.map.get('s4').rounds, 0);
    assert.equal(store.map.get('s4').last.ok, true);
});

test('a broken run is classified before the budget is charged', async () => {
    // The classification is an ordering rule: a run that never reached a verdict
    // keeps the budget it found, even when that budget is already spent. This used
    // to be asserted against the source text, which pinned wording instead of
    // behaviour.
    const store = state();
    const log = ctx();
    const target = agent('s5');
    let steers = 0;
    target.steer = () => { steers += 1; };
    store.remember('s5', { rounds: 2, turn: 2, last: { ok: false, code: 1, at: 1, script: join(workdir, 'verify.sh') }, at: Date.now(), inflight: false });
    await onTurnStopping(log, config, store.map, store.remember, { agent: target, signal: { aborted: false }, turn: 2 }, async () => ({ ok: false, broken: true, code: null, out: 'timed out', seconds: 30, timedOut: true }));
    const record = store.map.get('s5');
    assert.equal(record.rounds, 2, 'a spent budget stays where it was');
    assert.equal(record.last.broken, true);
    assert.equal(steers, 0, 'a broken instrument never steers');
});
