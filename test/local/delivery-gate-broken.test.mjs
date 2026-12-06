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

test('the gate classifies before it charges the budget', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../lib/components/delivery-gate/index.js', import.meta.url), 'utf8');
    const broken = source.indexOf('result.broken === true');
    const charge = source.indexOf('const rounds = prev.rounds + 1;');
    assert.notEqual(broken, -1, 'the broken branch exists');
    assert.ok(broken < charge, 'the broken branch runs before the budget is charged');
    const gate = readFileSync(new URL('../../lib/delivery-gate/gate.js', import.meta.url), 'utf8');
    assert.match(gate, /broken: acceptanceBroken\(\{ code, timedOut \}\)/u);
});
