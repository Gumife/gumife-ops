/**
 * Guards the two things a deferred publication pass can get wrong without anyone
 * noticing: it can fail where no caller is left to catch it, and it can record the
 * failure under a class the ledger silently refuses to write.
 *
 * Three separate defects motivated this file:
 *  - `registrar.js` and `official-tool-hiding.js` recorded `reason: 'deferred-failed'`,
 *    which was not in `REASONS`, so `closedShape` refused the row and the failure left
 *    no trace anywhere (the source-text check in `tools-change-batch` matched the same
 *    rejected string, so it stayed green).
 *  - `session-shells.js` ran its deferred reconcile inside `try/finally`, so a throwing
 *    pass escaped as an uncaught exception while every awaiter saw success.
 *  - `attach()` recorded its entry before calling `agent.ctx.plugin`; a throwing plugin
 *    left the entry behind, and `entries.has(agent)` then made every later attempt skip
 *    that Agent, with `reconcilePass` quietly skipping an entry that has no ctx.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// Records go to a per-run file instead of the real sink, so this file can read one back: the
// class a deferred pass records has to travel with the message that caused it, or the row only
// says 'something threw'.
const recordDir = mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-publication-'));
const recordFile = path.join(recordDir, 'publication.jsonl');
process.env.DSH_OPS_PUBLICATION_LOG = recordFile;
const { createPublicationLog, REASONS, LAYERS } = await import('../../lib/publication/publication-ledger.js');
const { mountSessionBash } = await import('../../lib/session-shells.js');

const rootPath = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1');

function jsFiles(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) {
            jsFiles(full, out);
            continue;
        }
        if (name.endsWith('.js') && !name.includes('.bak'))
            out.push(full);
    }
    return out;
}

test('the ledger accepts the class the deferred paths record', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-ledger-'));
    const file = path.join(dir, 'publication.jsonl');
    const log = createPublicationLog({ target: file });
    assert.equal(log.record({ kind: 'error', layer: 'replace', site: 'registrar:refresh', reason: 'deferred-failed' }), true,
        'a deferred failure must be writable, not refused for naming its own class');
    assert.equal(log.record({ kind: 'error', layer: 'shell', site: 'shell:reconcile', reason: 'deferred-failed' }), true);
    assert.equal(log.record({ kind: 'error', layer: 'replace', site: 'registrar:refresh', reason: 'deferred-broke' }), false,
        'an unlisted class is still refused');
    const text = readFileSync(file, 'utf8');
    assert.equal(text.split('deferred-failed').length - 1, 2);
});

test('every direct publicationRecord call names a reason and layer the ledger keeps', () => {
    const offenders = [];
    let sites = 0;
    for (const file of jsFiles(path.join(rootPath, 'lib'))) {
        const text = readFileSync(file, 'utf8');
        // A brace-balanced regex stops at the first `{})` inside a spread, which hid
        // `lifecycle-failed` from this very gate: read a window after each call instead.
        for (let at = text.indexOf('publicationRecord('); at !== -1; at = text.indexOf('publicationRecord(', at + 1)) {
            const body = text.slice(at, at + 300);
            sites++;
            const reason = /reason:\s*'([^']+)'/u.exec(body)?.[1];
            const layer = /layer:\s*'([^']+)'/u.exec(body)?.[1];
            const where = path.relative(rootPath, file) + ': ' + body.trim().slice(0, 80);
            if (reason !== undefined && !REASONS.includes(reason))
                offenders.push(where + ' -> reason ' + JSON.stringify(reason));
            if (layer !== undefined && !LAYERS.includes(layer))
                offenders.push(where + ' -> layer ' + JSON.stringify(layer));
            // A deferred failure with no message is undiagnosable by construction: the class
            // says a pass threw, and nothing says which call did it.
            if (reason === 'deferred-failed' && !/note:\s*\S/u.test(body))
                offenders.push(where + ' -> deferred-failed without note');
        }
    }
    assert.ok(sites >= 10, 'the scan found the call sites: ' + sites);
    assert.deepEqual(offenders, []);
});

const SHELLS = { bash: { available: true, detail: '' } };
const CONFIG = { publishBashTool: true };
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
const TOOLS_CTX = { tools: {}, get: () => undefined, effect: (fn) => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => { }; } };

function fakeRow() {
    const handlers = new Map();
    const warnings = [];
    const warn = (message) => { warnings.push(String(message)); };
    const inner = () => ({ logger: { warn }, get: () => undefined, effect: (fn) => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => { }; } });
    const ctx = {
        logger: { warn },
        on: (name, handler) => { handlers.set(name, handler); return () => handlers.delete(name); },
        effect: (fn) => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => { }; },
        inject: (_names, callback) => callback(inner()),
        get: (name) => name === 'agents' ? { list: () => [] } : undefined,
        plugin: () => Promise.resolve(),
    };
    return { ctx, handlers, warnings };
}

function fakeAgent(id, sessionId, plugin) {
    return { id, session: { id: sessionId }, ctx: { plugin } };
}

const attachPlugin = (calls) => (factory) => {
    calls.count += 1;
    factory({ inject: (_names, callback) => callback(TOOLS_CTX) });
    return Promise.resolve();
};

test('a throwing deferred reconcile is logged instead of thrown into the host', async () => {
    // The gate itself is guarded (session-shells-gate-failure covers that), so this test reaches
    // the deferred catch through the pass's other unguarded host read: the mask branch asks
    // `ctx.get('tools')` for a session the gate denies.
    let blowUp = false;
    let gateCalls = 0;
    const gate = { allows: () => { gateCalls += 1; return false; } };
    const { ctx, handlers, warnings } = fakeRow();
    const readService = ctx.get;
    ctx.get = (name) => { if (blowUp && name === 'tools') throw new Error('mode resolution blew up'); return readService(name); };
    const mounted = mountSessionBash(ctx, CONFIG, SHELLS, gate);
    assert.equal(typeof mounted?.reloadBash, 'function', 'the row mounted');
    const calls = { count: 0 };
    const agent = fakeAgent('agent-1', 'session-1', attachPlugin(calls));
    await handlers.get('agent/created')({ agent });
    await tick();
    blowUp = true;
    handlers.get('session/event')({}, { type: 'sandbox/mode' });
    await tick();
    const failed = warnings.filter(message => message.includes('deferred bash reconcile failed'));
    assert.equal(failed.length, 1, 'the failure is reported once: ' + JSON.stringify(warnings));
    assert.ok(failed[0].includes('mode resolution blew up'), 'and it keeps the cause: ' + failed[0]);
    const rows = readFileSync(recordFile, 'utf8').trim().split(String.fromCharCode(10)).map(line => JSON.parse(line));
    const failedRows = rows.filter(row => row.reason === 'deferred-failed' && row.site === 'shell:reconcile');
    assert.equal(failedRows.length, 1, 'the failure reaches the ledger once: ' + JSON.stringify(rows));
    assert.ok(String(failedRows[0].note ?? '').includes('mode resolution blew up'), 'and the row carries the cause: ' + JSON.stringify(failedRows[0]));
    blowUp = false;
    const before = gateCalls;
    handlers.get('session/event')({}, { type: 'sandbox/mode' });
    await tick();
    assert.ok(gateCalls > before, 'the queue is not wedged by the failure');
    assert.equal(warnings.filter(message => message.includes('deferred bash reconcile failed')).length, 1);
});

test('an Agent whose injected scope is retired is skipped, not thrown from', async () => {
    // The retired scope throws on the first service read, and the publish loop reads `entry.ctx.tools`
    // before it can decide anything: the production row named that line, `at reconcilePass (session-shells.js:336)`.
    const retired = () => new Proxy({ effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => { }; }, get: () => undefined }, {
        get: (target, key) => { if (key === 'tools') throw new Error('cannot get required service "tools" in inactive context'); const value = target[key]; return typeof value === 'function' ? value.bind(target) : value; },
    });
    const { ctx, handlers, warnings } = fakeRow();
    const mounted = mountSessionBash(ctx, CONFIG, SHELLS, { allows: () => true });
    const since = new Date().toISOString();
    const attachRetired = (factory) => { factory({ inject: (_names, callback) => callback(retired()) }); return Promise.resolve(); };
    const agent = fakeAgent('agent-retired', 'session-retired', attachRetired);
    await handlers.get('agent/created')({ agent });
    await tick();
    assert.equal(await mounted.reloadBash(agent), false, 'a retired entry cannot answer for its bash layer');
    await tick();
    const fresh = readFileSync(recordFile, 'utf8').trim().split(String.fromCharCode(10)).filter(Boolean).map(line => JSON.parse(line)).filter(row => row.at >= since);
    assert.deepEqual(fresh.filter(row => row.reason === 'deferred-failed'), [], 'one dead entry must not take the pass down');
    assert.deepEqual(warnings.filter(message => message.includes('deferred bash reconcile failed')), []);
});
test('a plugin that refuses the attach leaves no entry behind to block the retry', async () => {
    let calls = 0;
    let ok = false;
    const { ctx, handlers, warnings } = fakeRow();
    mountSessionBash(ctx, CONFIG, SHELLS, { allows: () => true });
    const plugin = (factory) => {
        calls += 1;
        if (!ok) throw new Error('plugin refused');
        factory({ inject: (_names, callback) => callback(TOOLS_CTX) });
        return Promise.resolve();
    };
    const agent = fakeAgent('agent-2', 'session-2', plugin);
    await handlers.get('agent/created')({ agent });
    assert.equal(calls, 1);
    assert.ok(warnings.some(message => message.includes('could not be attached')), 'the refusal is named: ' + JSON.stringify(warnings));
    ok = true;
    await handlers.get('agent/created')({ agent });
    assert.equal(calls, 2, 'the next attempt reaches the plugin instead of seeing a stale entry');
});
