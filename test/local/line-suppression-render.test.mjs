// `lineNumbers: false` suppresses the number by writing `line: 0` (the sentinel the
// #1045 repair codified in test/local/upstream-fixes.test.mjs). The renderer must not
// print that sentinel: a transcript line "0 | end" claims a line that cannot exist.
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderNative } from '../../lib/projections/native/render.js';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';

const flat = (value) => (Array.isArray(value) ? value.join('\n') : String(value));

function render(line, args) {
    const value = {
        status: 'completed', matched: 1, failed: 0, omitted: 0, total: 1,
        scanComplete: true, pageComplete: true, complete: true,
        items: [{ path: 'a.txt', line, text: 'end' }],
    };
    return flat(renderNative('grep', args, value));
}

test('a suppressed line never renders as the number zero', () => {
    const text = render(0, { path: '.', pattern: 'end', lineNumbers: false });
    assert.match(text, /a\.txt \| end/u, text);
    assert.doesNotMatch(text, /0 \|/u, text);
    assert.doesNotMatch(text, /a\.txt:0/u, text);
});

test('a real line still renders as its number', () => {
    const text = render(3, { path: '.', pattern: 'end' });
    assert.match(text, /a\.txt:3 \| end/u, text);
});

test('the projection keeps the sentinel as the documented suppression marker', () => {
    const raw = { status: 'completed', complete: true, items: [{ path: 'a.js', line: 45, text: 'function f()', kind: 'function' }] };
    const suppressed = toOutcome('grep', { outputMode: 'definitions', lineNumbers: false }, raw);
    assert.equal(suppressed.data.items[0].line, 0, "definitions rows carry the sentinel");
    const content = toOutcome('grep', { outputMode: 'content', lineNumbers: false }, raw);
    assert.equal(content.data.items[0].line, 45, "content rows are passed through");
});