// Three surfaces take whatever the worker or the ledger hands them. None of them may throw: a
// throw in a projection loses the tool result, and a throw in the usage report kills the only
// window an operator has. These cases use a fixed seed so a failure is reproducible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';
import { renderNative } from '../../lib/projections/native/render.js';
import { continuationFor, decodeContinuation } from '../../lib/projections/ptc/continuation.js';
import { spillResult } from '../../lib/execution/spill.js';
import { outcomeFlags, summarizeUsage } from '../../lib/kernel/tool-usage.js';

/** mulberry32: a fixed stream of values, so a counterexample can be replayed. */
function seeded(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const POOL = [undefined, null, 0, -1, 1, 1.5, '', 'x', 'completed', 'partial', 'error', 'planned', [], {}, true, false, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53];
const KEYS = ['status', 'value', 'complete', 'truncated', 'truncatedBy', 'nextOffset', 'nextIndex', 'pending', 'total', 'omitted', 'items', 'matched', 'matchedObserved', 'scanComplete', 'pageComplete', 'scannedFiles', 'skipReasons', 'revision', 'lineCount', 'path', 'failed', 'skipped', 'error', 'reference', 'nextAction', 'continuation', 'bytes', 'omittedItems', 'spillPath', 'spillBytes', 'line', 'text', 'truncatedInLine', 'metadataWarnings'];
const TOOLS = ['inspect_local_file', 'read_files', 'glob', 'grep', 'read_table', 'read_docx', 'read_pdf', 'diff', 'result', 'stat', 'batch', 'edit_file'];

function* shapes(count, seed) {
    const random = seeded(seed);
    for (let i = 0; i < count; i += 1) {
        const value = {};
        const fields = 1 + Math.floor(random() * 6);
        for (let k = 0; k < fields; k += 1) value[KEYS[Math.floor(random() * KEYS.length)]] = POOL[Math.floor(random() * POOL.length)];
        const tool = TOOLS[Math.floor(random() * TOOLS.length)];
        const args = { offset: POOL[Math.floor(random() * POOL.length)], limit: 5, files: random() < 0.3 ? [{ path: 'x', offset: 1 }] : undefined };
        yield { tool, args, value };
    }
}

test('no malformed worker value makes a projection throw', () => {
    for (const { tool, args, value } of shapes(600, 20261216)) {
        assert.doesNotThrow(() => toOutcome(tool, args, value, undefined), tool + ' ' + JSON.stringify(value));
        const rendered = renderNative(tool, args, value);
        assert.equal(typeof rendered, 'string', tool + ' must render text: ' + JSON.stringify(value));
        const token = continuationFor(tool, args, value);
        assert.equal(token === undefined || typeof token === 'string', true, 'a token is a string or nothing');
        if (token !== undefined) decodeContinuation(token);
    }
});

test('spilling never throws and never rewrites a value it declines to spill', () => {
    const small = { status: 'completed', items: [{ text: 'x' }] };
    assert.equal(spillResult(small, { tool: 'read_files', args: null, sessionId: 's1', readOnly: false }), small);
    assert.equal(spillResult(small, { tool: 'read_files', args: null, sessionId: '', readOnly: false }), small);
    assert.equal(spillResult(small, { tool: 'read_files', args: null, sessionId: 's1', readOnly: true }), small);
    for (const value of [undefined, null, {}, { items: 'x' }, { status: 'error', items: [] }])
        assert.doesNotThrow(() => spillResult(value, { tool: 'read_files', args: null, sessionId: 's1', readOnly: false }));
});

test('the summarizer answers three booleans for any status, and tolerates odd rows', () => {
    for (const value of [undefined, null, {}, [], 0, 'x', 'planned', 'partial']) {
        const flags = outcomeFlags(value);
        assert.equal(['ok', 'partial', 'failed'].every(key => typeof flags[key] === 'boolean'), true, JSON.stringify(value));
        assert.equal([flags.ok, flags.partial, flags.failed].filter(Boolean).length <= 1, true, 'one verdict at most: ' + JSON.stringify(flags));
    }
    // readUsage drops rows that are not objects with a string api; this asserts the summarizer's half.
    assert.doesNotThrow(() => summarizeUsage([{ api: 'grep', status: 'completed', ok: true }, { api: 'x', status: 'weird' }]));
});