// The PTC admission check asks "is this step PTC?" on every accepted call, and each answer used to
// be a whole system-prompt assembly (F282). The answer cannot change while the presentation revision
// holds, so it is memoized per agent and revision — but only once it has completed, because a probe
// can nest into another assembly, and waiting on the outer promise from inside it would hang.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { revisionMemo } from '../../lib/publication/presentation.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name) => readFileSync(path.join(root, 'lib', name), 'utf8');
const agent = () => ({ session: {} });

/** A counter around the memo, with a mutable revision. */
function harness() {
    let revision = 1;
    const calls = [];
    const asked = revisionMemo(() => revision);
    const probe = (which) => async () => { calls.push(which); return which; };
    return { asked, probe, calls, bump: () => { revision += 1; }, revision: () => revision };
}

test('one probe per agent and revision', async () => {
    const h = harness();
    const subject = agent();
    assert.equal(await h.asked(subject, h.probe('a')), 'a');
    assert.equal(await h.asked(subject, h.probe('b')), 'a', 'the second question is answered from the memo');
    assert.deepEqual(h.calls, ['a']);
});

test('a revision bump asks again', async () => {
    const h = harness();
    const subject = agent();
    await h.asked(subject, h.probe('a'));
    h.bump();
    assert.equal(await h.asked(subject, h.probe('b')), 'b');
    assert.deepEqual(h.calls, ['a', 'b']);
});

test('agents are memoized apart', async () => {
    const h = harness();
    await h.asked(agent(), h.probe('a'));
    await h.asked(agent(), h.probe('b'));
    assert.deepEqual(h.calls, ['a', 'b']);
});

test('an in-flight probe is never shared, so a nested assembly cannot deadlock', async () => {
    const h = harness();
    const subject = agent();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const slow = async () => { h.calls.push('slow'); await gate; return 'slow'; };
    const first = h.asked(subject, slow);
    // The nested question arrives while the first probe is still assembling: it must compute its
    // own answer instead of awaiting the outer promise.
    const second = await h.asked(subject, h.probe('nested'));
    assert.equal(second, 'nested');
    release();
    assert.equal(await first, 'slow');
    assert.deepEqual(h.calls, ['slow', 'nested']);
});

test('a change that lands during the probe is not trusted afterwards', async () => {
    const h = harness();
    const subject = agent();
    const racy = async () => { h.calls.push('racy'); h.bump(); return 'stale'; };
    assert.equal(await h.asked(subject, racy), 'stale');
    assert.equal(await h.asked(subject, h.probe('fresh')), 'fresh', 'the memo must be tagged with the revision it started under');
    assert.deepEqual(h.calls, ['racy', 'fresh']);
});

test('a rejected probe is not memoized', async () => {
    const h = harness();
    const subject = agent();
    await assert.rejects(h.asked(subject, async () => { h.calls.push('boom'); throw new Error('assemble failed'); }), /assemble failed/u);
    assert.equal(await h.asked(subject, h.probe('ok')), 'ok');
    assert.deepEqual(h.calls, ['boom', 'ok']);
});

test('the admission path is memoized and the presentation hook is not', () => {
    const source = read('publication/ptc.js');
    assert.match(source, /const askedPtc = revisionMemo\(\(\) => presentationRevision\);/u);
    assert.match(source, /const ptc = await askedPtc\(entry\.agent, \(\) => probePtc\(entry\.agent, exec\.signal\)\)/u);
    // The host asks the hook while assembling its own prompt, so a stale answer there could claim a
    // presentation that no longer holds: that call stays on the uncached probe.
    assert.match(source, /presentation = \(activation\) => probePtc\(activation\.agent, activation\.signal\);/u);
    assert.doesNotMatch(source, /presentation = \(activation\) => askedPtc/u);
});
