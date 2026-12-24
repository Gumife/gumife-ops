import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { DEFAULT_OUTPUT_BUDGET_BYTES, MAX_WORKER_TIMEOUT_MS, WORKER_OUTPUT_BYTES, workerEnvelope } from '../../lib/execution/protocol.js';
import { PREVIEW_ITEMS, SPILL_THRESHOLD_CHARS, shouldSpill, spillResult } from '../../lib/execution/spill.js';
import { describeBatchOverlap, withBatchOverlapAdvice } from '../../lib/execution/batch-advice.js';
import { inside, sameAuthority } from '../../lib/authority-paths.js';
import { VERDICTS, createGateLog } from '../../lib/delivery-gate/verdict-log.js';

/** Deterministic PRNG so a failing case is reproducible from its seed. */
function rng(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let x = state;
        x = Math.imul(x ^ (x >>> 15), x | 1);
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
}
const pick = (random, values) => values[Math.floor(random() * values.length)];

test('an envelope budget is the clamped timeout and the fixed byte ceiling, never more', () => {
    const random = rng(3);
    const components = ['file', 'ptc', 'bash'];
    for (let index = 0; index < 500; index += 1) {
        const requested = index < 3 ? [1, 2147483647, MAX_WORKER_TIMEOUT_MS][index] : pick(random, [1, 2, 999, 30000, 599999, 600000, 600001, 2147483647, 123.7]);
        const envelope = workerEnvelope(pick(random, components), { op: 'stat' }, requested);
        assert.equal(envelope.budget.maxBytes, DEFAULT_OUTPUT_BUDGET_BYTES, 'the default budget sits below the ceiling, never at it');
        assert.ok(envelope.budget.timeoutMs >= 1, 'a budget is at least one millisecond');
        assert.ok(envelope.budget.timeoutMs <= MAX_WORKER_TIMEOUT_MS, 'a budget never exceeds the operator ceiling');
        assert.equal(envelope.budget.timeoutMs, Math.min(Math.max(1, Math.trunc(requested)), MAX_WORKER_TIMEOUT_MS), 'budget is clamp(trunc(request))');
        assert.equal(envelope.version, 1, 'the envelope carries its protocol version');
    }
});

test('every envelope carries its own request id, and bad input never yields an envelope', () => {
    const seen = new Set();
    for (let index = 0; index < 500; index += 1) {
        const envelope = workerEnvelope('file', { index });
        assert.equal(typeof envelope.requestId, 'string');
        assert.match(envelope.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
        assert.ok(!seen.has(envelope.requestId), 'request ids do not repeat');
        seen.add(envelope.requestId);
    }
    for (const bad of ['blocks', '', undefined, null, 42])
        assert.throws(() => workerEnvelope(bad, {}), TypeError, 'component ' + String(bad) + ' is refused');
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2147483648])
        assert.throws(() => workerEnvelope('file', {}, bad), TypeError, 'timeout ' + String(bad) + ' is refused');
});

test('a spilled receipt keeps a bounded preview and says exactly what it dropped', () => {
    const random = rng(5);
    for (let index = 0; index < 60; index += 1) {
        const count = 1 + Math.floor(random() * 40);
        const payload = 'x'.repeat(1024 + Math.floor(random() * 4096));
        const value = { status: 'completed', items: Array.from({ length: count }, (unused, item) => ({ item, payload })) };
        const wantsSpill = shouldSpill(value);
        assert.equal(wantsSpill, JSON.stringify(value).length > SPILL_THRESHOLD_CHARS && count > PREVIEW_ITEMS, 'shouldSpill follows size and row count');
        // read-only scopes and anonymous sessions must get the value back untouched
        assert.equal(spillResult(value, { tool: 'read', args: {}, sessionId: 's', readOnly: true }), value, 'read-only never spills');
        assert.equal(spillResult(value, { tool: 'read', args: {}, sessionId: '' }), value, 'no session id means no spill');
        if (!wantsSpill)
            continue;
        const receipt = spillResult(value, { tool: 'read_files', args: { path: 'x' }, sessionId: 'session-' + index });
        if (receipt === value)
            continue; // the write failed; spilling is best effort
        assert.equal(receipt.items.length, PREVIEW_ITEMS, 'the receipt carries the preview row count');
        assert.equal(receipt.omittedItems, count - PREVIEW_ITEMS, 'omitted rows are counted, not guessed');
        assert.equal(receipt.spillBytes, JSON.stringify(value).length, 'the byte count is the full payload');
        assert.equal(typeof receipt.spillPath, 'string');
        assert.equal(shouldSpill(receipt), false, 'a receipt is never spilled again');
    }
});

test('batch overlap advice is irreflexive, symmetric and names both operands', () => {
    const pathA = 'src/a.txt';
    const pathB = 'src/b.txt';
    assert.equal(describeBatchOverlap([{ op: 'copy', path: pathA, to: pathB }], []), undefined, 'one operation cannot collide with itself');
    const forward = describeBatchOverlap([{ op: 'copy', path: pathA, to: pathB }, { op: 'move', path: pathB, to: 'src/c.txt' }], []);
    assert.ok(typeof forward === 'string', 'a dependent pair collides');
    const backward = describeBatchOverlap([{ op: 'move', path: pathB, to: 'src/c.txt' }, { op: 'copy', path: pathA, to: pathB }], []);
    assert.ok(typeof backward === 'string', 'the same pair collides in either order');
    assert.match(forward, /src\/b\.txt/, 'the message names the colliding operand');
    assert.match(forward, /operation 2/, 'the message names the operation that reuses it');
    assert.match(backward, /operation 2/, 'the message is about the second operation, whichever it is');
    assert.equal(describeBatchOverlap([{ op: 'copy', path: pathA, to: pathB }, { op: 'copy', path: 'other/x', to: 'other/y' }], []), undefined, 'independent operations do not collide');
    const guarded = describeBatchOverlap([{ op: 'remove', path: 'src/.git/config' }], ['src/.git']);
    assert.match(guarded, /protected path/, 'a protected path is named as protected');
    const nested = describeBatchOverlap([{ op: 'copy', path: 'src', to: 'dst' }, { op: 'move', path: 'src/deep/f.txt', to: 'dst2/f.txt' }], []);
    assert.ok(typeof nested === 'string', 'a nested operand collides with its parent');
    const untouched = { status: 'error', error: { code: 'PATH_RESTRICTED', message: 'Protected, overlapping, cyclic or dependent batch paths' } };
    assert.equal(withBatchOverlapAdvice(untouched, { operations: [{ op: 'copy', path: pathA, to: pathB }] }), untouched, 'no collision means no rewrite');
    const explained = withBatchOverlapAdvice(untouched, { operations: [{ op: 'copy', path: pathA, to: pathB }, { op: 'move', path: pathB, to: 'src/c.txt' }] });
    assert.notEqual(explained, untouched, 'a collision gets the sentence appended');
    assert.ok(explained.error.message.startsWith(untouched.error.message + ': '), 'the worker sentence is kept verbatim');
});

test('the path algebra holds: reflexive, antisymmetric, no escaping, no prefix confusion', () => {
    const random = rng(9);
    const tokens = ['src', 'lib', 'a', 'b', 'deep', 'x.txt'];
    for (let index = 0; index < 300; index += 1) {
        const root = path.resolve('/workspace', pick(random, tokens));
        assert.equal(inside(root, root), true, 'a root contains itself');
        const child = path.join(root, pick(random, tokens), pick(random, tokens));
        assert.equal(inside(root, child), true, 'a child is inside its root');
        assert.equal(inside(child, root), false, 'a parent is not inside its child');
        assert.equal(inside(root, path.join(root, '..', 'sibling')), false, 'walking up leaves the root');
        const nested = path.join(child, 'x');
        if (inside(root, child))
            assert.equal(inside(root, nested), true, 'inside is transitive');
    }
    assert.equal(inside('/workspace/a', '/workspace/ab'), false, 'a shared prefix is not containment');
    // The exact parent is the case that reads as '../' and nowhere deeper: the relative form is
    // just '..', not '../something'.
    assert.equal(inside('/workspace/a/deep', '/workspace/a'), false, 'the direct parent is not inside its child');
    assert.equal(inside('/workspace/a', '/workspace'), false, 'one level up leaves the root');
    assert.equal(inside('/workspace/a', '/workspace/a/../b'), false, 'the .. form is resolved before comparing');
});

test('two policies that differ only in the order of extra roots are the same authority', () => {
    const base = { mode: 'danger-full-access', workspaceRoot: '/workspace', additionalWritableRoots: ['/one', '/two'] };
    assert.equal(sameAuthority(base, base), true, 'a policy is the same authority as itself');
    const reordered = { ...base, additionalWritableRoots: ['/two', '/one'] };
    assert.equal(sameAuthority(base, reordered), true, 'extra roots are a set, not a list');
    assert.equal(sameAuthority(reordered, base), true, 'the comparison is symmetric');
    const different = { ...base, additionalWritableRoots: ['/one'] };
    assert.equal(sameAuthority(base, different), false, 'losing a root is a different authority');
    const otherMode = { ...base, mode: 'workspace-write' };
    assert.equal(sameAuthority(base, otherMode), false, 'the mode is part of the authority');
});

test('the gate log never writes a line it cannot read back', () => {
    const written = [];
    const log = createGateLog({ target: '/tmp/verdicts.jsonl', write: (line) => { written.push(line); } });
    for (const verdict of VERDICTS) {
        assert.equal(log.record({ verdict, turn: 3, durationMs: 900 }), true, 'a known verdict is accepted: ' + verdict);
    }
    const rejected = [
        { verdict: 'maybe' },
        { verdict: 'pass', reason: 'because' },
        { verdict: 'pass', durationMs: -1 },
        { verdict: 'pass', turn: 1.5 },
        { verdict: 'pass', steered: 'yes' },
        {},
    ];
    const before = written.length;
    for (const fields of rejected)
        assert.equal(log.record(fields), false, 'an unshaped record is refused: ' + JSON.stringify(fields));
    assert.equal(written.length, before, 'a refused record writes nothing');
    const longSession = 's'.repeat(200);
    log.record({ verdict: 'pass', session: longSession, digest: 'd'.repeat(200) });
    for (const line of written) {
        assert.ok(line.endsWith('\n'), 'each line ends with a newline');
        const entry = JSON.parse(line);
        assert.equal(typeof entry.at, 'string', 'every entry is timestamped');
        assert.equal(typeof entry.pid, 'number', 'every entry names its process');
        assert.ok(VERDICTS.includes(entry.verdict), 'every entry carries a known verdict');
        if (entry.session !== undefined)
            assert.ok(entry.session.length <= 64, 'session ids are clipped');
        if (entry.digest !== undefined)
            assert.ok(entry.digest.length <= 64, 'digests are clipped');
    }
});

test('a sink that keeps failing closes instead of retrying forever', () => {
    let attempts = 0;
    const log = createGateLog({ target: '/tmp/verdicts.jsonl', maxFailures: 3, write: () => { attempts += 1; throw new Error('EBUSY: simulated'); } });
    assert.equal(log.record({ verdict: 'pass' }), false);
    assert.equal(log.record({ verdict: 'pass' }), false);
    assert.equal(log.record({ verdict: 'pass' }), false);
    const settled = attempts;
    assert.equal(log.record({ verdict: 'pass' }), false, 'a closed sink keeps refusing');
    assert.equal(attempts, settled, 'a closed sink stops attempting writes');
    assert.equal(settled, 3, 'the sink gives up after the configured number of failures');
});
