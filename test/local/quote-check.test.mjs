import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    quotedSpans, normaliseQuote, surfaceText, unfoundQuotes,
    quoteBlock, quoteCheck, quoteHookDecision, QUOTE_TOOL, MIN_QUOTE_CHARS,
} from '../../lib/ptc/quote-check.js';

const sessionOf = (texts) => ({
    surface: { nodes: texts.map((_, index) => index + 1) },
    eventAt(seq) {
        const text = texts[seq - 1];
        if (text === undefined) throw new Error('missing event');
        return { data: { content: [{ type: 'text', text }] } };
    },
});

test('the parser finds every quote style and drops repeats', () => {
    const text = '「跑一遍测试」 then "ship it" then “好的” then 「跑一遍测试」';
    assert.deepEqual(quotedSpans(text).sort(), ['ship it', '好的', '跑一遍测试'].sort());
});

test('a one-character span is punctuation, not evidence', () => {
    assert.equal(MIN_QUOTE_CHARS, 2);
    assert.deepEqual(quotedSpans('「a」 and 「」 and ""'), []);
});

test('quotes never span a line break', () => {
    assert.deepEqual(quotedSpans('"open\nclosed"'), []);
});

test('comparison ignores whitespace and quote glyphs', () => {
    assert.equal(normaliseQuote(' a  b\n\u3000c '), 'abc');
    assert.equal(normaliseQuote('“好的”'), normaliseQuote('"好的"'));
    assert.equal(normaliseQuote(undefined), '');
});

test('the surface text joins text parts and skips the rest', () => {
    const session = {
        surface: { nodes: [1, 2, 3] },
        eventAt(seq) {
            if (seq === 1) return { data: { content: [{ type: 'text', text: 'alpha' }] } };
            if (seq === 2) return { data: { content: [{ type: 'image' }] } };
            return { data: {} };
        },
    };
    assert.equal(surfaceText(session), 'alpha');
});

test('an unreadable surface yields an empty string, never a throw', () => {
    assert.equal(surfaceText({ surface: { nodes: [1] }, eventAt() { throw new Error('gone'); } }), '');
    assert.equal(surfaceText(undefined), '');
});

test('a quote already in the session passes, a fabricated one does not', () => {
    const history = '请 「跑一遍测试」 然后汇报，顺便把 ship it 也做了';
    assert.deepEqual(unfoundQuotes(['the task is 「跑一遍测试」'], history), []);
    assert.deepEqual(unfoundQuotes(['the task is "ship it"'], history), []);
    assert.deepEqual(unfoundQuotes(['the task is 「跑三遍测试」'], history), ['跑三遍测试']);
});

test('an empty history disables the check rather than blocking every card', () => {
    assert.deepEqual(unfoundQuotes(['"anything"'], ''), []);
});

test('a call without quotes is never touched', () => {
    const session = sessionOf(['请跑测试']);
    assert.equal(quoteCheck(session, { todos: [{ content: 'run the tests', status: 'pending' }] }), undefined);
    assert.equal(quoteCheck(session, {}), undefined);
    assert.equal(quoteCheck(session, { todos: [] }), undefined);
});

test('an unreadable session disables the check', () => {
    const session = { surface: { nodes: [1] }, eventAt() { throw new Error('gone'); } };
    assert.equal(quoteCheck(session, { todos: [{ content: '"invented"', status: 'pending' }] }), undefined);
});

test('a fabricated quote blocks with the span and a corrective message', () => {
    const session = sessionOf(['请跑测试']);
    const decision = quoteCheck(session, { todos: [{ content: 'the operator asked for 「部署到生产」', status: 'pending' }] });
    assert.equal(decision.kind, 'block');
    assert.equal(decision.info.code, 'QUOTE_NOT_FOUND');
    assert.deepEqual(decision.info.quotes, ['部署到生产']);
    const text = decision.feedback[0].text;
    assert.match(text, /部署到生产/);
    // The block arrives from tools/post-execute, so the list was already written. A message that
    // says otherwise sends the model looking for a write it does not need to redo from scratch.
    assert.doesNotMatch(text, /nothing was saved|not saved|nothing changed/i);
    assert.match(text, /runs after the call took effect/);
    assert.match(text, /reissue/);
    assert.equal(decision.feedback[0].type, 'text');
});

test('only an accept decision on todo_write is inspected', () => {
    const session = sessionOf(['请跑测试']);
    const blocked = { kind: 'block', feedback: [{ type: 'text', text: 'earlier policy' }] };
    assert.equal(quoteHookDecision({ name: QUOTE_TOOL, arguments: { todos: [{ content: '"invented"' }] } }, blocked, session), blocked);
    assert.equal(quoteHookDecision({ name: 'run_code', arguments: { code: '"invented"' } }, { kind: 'accept' }, session).kind, 'accept');
    assert.equal(quoteHookDecision({ name: QUOTE_TOOL, signal: { aborted: true }, arguments: { todos: [{ content: '"invented"' }] } }, { kind: 'accept' }, session).kind, 'accept');
});

test('a throwing session accepts the call', () => {
    const broken = { get surface() { throw new Error('boom'); } };
    const exec = { name: QUOTE_TOOL, arguments: { todos: [{ content: '"invented"' }] } };
    assert.equal(quoteHookDecision(exec, { kind: 'accept' }, broken).kind, 'accept');
});

test('the hook reads the call agent before the mounted one', () => {
    const callSession = sessionOf(['请跑测试']);
    const mounted = sessionOf([]);
    const exec = { name: QUOTE_TOOL, agent: { session: callSession }, arguments: { todos: [{ content: '"invented"' }] } };
    assert.equal(quoteHookDecision(exec, { kind: 'accept' }, mounted).kind, 'block');
});

test('the rule section is wired and the message names the tool', () => {
    const block = quoteBlock(['x'], 'todo_write');
    assert.match(block.feedback[0].text, /todo_write/);
});

test('ptc.js mounts the check beside the standing rules', async () => {
    const source = await readFile(new URL('../../lib/publication/ptc.js', import.meta.url), 'utf8');
    assert.match(source, /import \{ mountQuoteCheck \} from '\.\.\/ptc\/quote-check\.js'/);
    assert.match(source, /entry\.disposers\.push\(mountQuoteCheck\(entry\.ctx, agent\)\)/);
    const standing = source.indexOf('registerStandingGuidance(entry.ctx, agent)');
    const quotes = source.indexOf('mountQuoteCheck(entry.ctx, agent)');
    assert.ok(standing > 0 && quotes > standing, 'the quote check must mount beside the standing rules');
});

test('a quote cannot be stitched from the tail of one message and the head of the next', () => {
    // Whitespace is not evidence, so one glued string would match this fabricated phrase; the
    // per-piece comparison keeps the two messages apart.
    const session = sessionOf(['the tail is the quick', 'brown fox jumps']);
    assert.deepEqual(unfoundQuotes(['「the quickbrown fox」'], sessionOf(['the tail is the quick', 'brown fox jumps'])), ['the quickbrown fox']);
    assert.equal(quoteCheck(session, { todos: [{ content: '「the quickbrown fox」' }] })?.info?.code, 'QUOTE_NOT_FOUND');
});

test('the refusal is raised after the call, and says so', async () => {
    const source = await readFile(new URL('../../lib/ptc/quote-check.js', import.meta.url), 'utf8');
    assert.match(source, /ctx\.on\('tools\/post-execute'/);
    assert.doesNotMatch(source, /tools\/pre-execute/);
});

test('a quote that merely reflowed inside one message still passes', () => {
    assert.deepEqual(unfoundQuotes(['「ship it」'], ['the task is 「ship it」 today']), []);
    assert.deepEqual(unfoundQuotes(['「ship it」'], ['the task is 「ship \n it」 today']), []);
});

test('a quoted name is a reference, not a restatement', () => {
    assert.deepEqual(quotedSpans('修改 "lib/ptc/quote-check.js" 的判定'), []);
    assert.deepEqual(quotedSpans('把 "delivery-gate.enabled" 拨成 true'), []);
    assert.deepEqual(quotedSpans('更新 "package.json" 的 scripts'), []);
    assert.deepEqual(quotedSpans('把 "maxRounds" 调到 3'), []);
    assert.deepEqual(quotedSpans('跑 "run-all.sh"'), []);
});

test('prose and bare words are still checked', () => {
    assert.deepEqual(quotedSpans('用户说 "ship it tonight"'), ['ship it tonight']);
    assert.deepEqual(quotedSpans('「重启 dsh」'), ['重启 dsh']);
    assert.deepEqual(quotedSpans('「重启dsh」'), ['重启dsh']);
    assert.deepEqual(quotedSpans('"invented"'), ['invented']);
});

test('a todo that names a path passes, a fabricated requirement does not', () => {
    const session = sessionOf(['请看一下交付门的实现']);
    assert.equal(quoteCheck(session, { todos: [{ content: '修改 "lib/ptc/quote-check.js" 的判定', status: 'pending' }] }), undefined);
    assert.equal(quoteCheck(session, { todos: [{ content: '把 "maxRounds" 调到 3', status: 'pending' }] }), undefined);
    const blocked = quoteCheck(session, { todos: [{ content: 'the operator asked for 「部署到生产」', status: 'pending' }] });
    assert.equal(blocked.kind, 'block');
    assert.deepEqual(blocked.info.quotes, ['部署到生产']);
});

test('the exemption is a shape, not a list of files', async () => {
    const source = await readFile(new URL('../../lib/ptc/quote-check.js', import.meta.url), 'utf8');
    assert.match(source, /export const restatedQuote = /);
    assert.match(source, /const NAMES_SOMETHING = /);
    assert.match(source, /\|\| !NAMES_SOMETHING\.test\(span\)/);
    assert.match(source, /if \(span\.length >= MIN_QUOTE_CHARS && restatedQuote\(span\)\)/);
    assert.match(source, /checks quoted prose against this/);
    assert.doesNotMatch(source, /checks every quoted span against this/);
});
