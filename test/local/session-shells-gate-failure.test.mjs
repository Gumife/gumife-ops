/**
 * Guards the blast radius of one Agent's unreadable gate.
 *
 * `allowed()` builds the permission map before any publish, so a gate that threw while answering
 * for one Agent used to abort the entire reconcile pass: every other session's publish was
 * skipped, and the deferred caller recorded the failure as `reason: 'deferred-failed'` with no
 * session and no message. A probe with two Agents (A healthy, B throwing) measured +0 publishes in
 * that pass, then +2 once B recovered — the failing Agent cost A its resync too.
 *
 * A throwing gate is host state this plugin does not own. The predicate's answer for that Agent is
 * "not allowed"; the reason has to stay readable, so one `skip / predicate-failed` row is written
 * per pass, deduplicated by message.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// A per-run sink, so the rows this test causes can be read back instead of inferred.
const recordDir = mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-gate-'));
const recordFile = path.join(recordDir, 'publication.jsonl');
process.env.DSH_OPS_PUBLICATION_LOG = recordFile;
const { mountSessionBash } = await import('../../lib/session-shells.js');

const SHELLS = { bash: { available: true, detail: '' } };
const CONFIG = { publishBashTool: true };
const tick = (ms = 60) => new Promise(resolve => setTimeout(resolve, ms));

/** A host shape that allows publishing and reports nothing as visible, so every pass republishes. */
function harness() {
    const state = { registers: 0, warnings: [] };
    const warn = message => state.warnings.push(String(message));
    const tools = {
        register() { state.registers += 1; return () => { }; },
        restrict() { return () => { }; },
        get() { return null; },
        view() { return undefined; },
    };
    const policy = { resolve: () => ({ mode: 'danger-full-access' }) };
    const inner = { tools, get: name => (name === 'sandboxPolicy' ? policy : undefined), effect: (fn) => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => { }; }, fiber: { uid: 1, state: 0 }, logger: { warn } };
    const handlers = new Map();
    const ctx = {
        logger: { warn },
        on: (name, handler) => { handlers.set(name, handler); return () => handlers.delete(name); },
        effect: (fn) => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => { }; },
        inject: (_names, callback) => callback(inner),
        get: name => (name === 'agents' ? { list: () => [] } : name === 'sandboxPolicy' ? policy : undefined),
        plugin: () => Promise.resolve(),
        fiber: { uid: 1, state: 0 },
    };
    return { state, ctx, handlers, inner };
}

function agentOf(id, inner) {
    return { id, session: { id: 'session-' + id }, ctx: { plugin: (factory) => { factory({ inject: (_names, callback) => callback(inner) }); return Promise.resolve(); } } };
}

const rows = () => (readFileSync(recordFile, 'utf8').trim().split(String.fromCharCode(10)).filter(Boolean).map(line => JSON.parse(line)));

test("one Agent throwing must not cost the others their pass", async () => {
    const { state, ctx, handlers, inner } = harness();
    let throwing;
    const gate = { allows: (agent) => { if (agent.id === throwing) throw new Error('gate state unreadable for ' + agent.id); return true; } };
    mountSessionBash(ctx, CONFIG, SHELLS, gate);
    const A = agentOf('A', inner);
    const B = agentOf('B', inner);
    await handlers.get('agent/created')({ agent: A });
    await handlers.get('agent/created')({ agent: B });
    await tick();
    const settled = state.registers;
    throwing = 'B';
    handlers.get('session/event')({}, { type: 'sandbox/mode' });
    await tick();
    assert.equal(state.registers, settled + 1, 'the healthy Agent still re-publishes in the failing pass: every pass republishes here, so the failing one must add exactly one');
    const failing = rows().filter(row => row.reason === 'deferred-failed');
    assert.deepEqual(failing, [], 'the gate failure no longer escapes the pass: ' + JSON.stringify(failing));
    const refusals = rows().filter(row => row.kind === 'skip' && row.reason === 'predicate-failed');
    assert.equal(refusals.length, 1, 'one refusal row per pass: ' + JSON.stringify(refusals));
    assert.ok(String(refusals[0].note ?? '').includes('gate state unreadable for B'), 'and it names the cause: ' + JSON.stringify(refusals[0]));
    throwing = undefined;
    handlers.get('session/event')({}, { type: 'sandbox/mode' });
    await tick(120);
    assert.equal(state.registers, settled + 3, 'both Agents republish once the gate answers again');
});

test('a gate that answers "no" is a refusal, not a failure to record', async () => {
    const { state, ctx, handlers, inner } = harness();
    // Both tests share one process-wide sink, so this one only reads the rows it caused.
    const already = rows().length;
    let refusing;
    const gate = { allows: (agent) => agent.id !== refusing };
    mountSessionBash(ctx, CONFIG, SHELLS, gate);
    const A = agentOf('A', inner);
    const B = agentOf('B', inner);
    await handlers.get('agent/created')({ agent: A });
    await tick();
    const before = state.registers;
    refusing = 'A';
    handlers.get('session/event')({}, { type: 'sandbox/mode' });
    await tick();
    assert.equal(state.registers, before, 'a denied session is not republished');
    assert.deepEqual(rows().slice(already).filter(row => row.kind === 'skip' && row.reason === 'predicate-failed'), [], 'an ordinary denial is not a gate failure');
});
