// Spilling used to be decided by the serialized JSON, which counts a repeated path once per row.
// The model pays for the rendered text, so the caller may pass its own measure; without one the
// serialized size stays the conservative default.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { estimatedTokens, renderedTokens, shouldSpill, SPILL_THRESHOLD_TOKENS } from '../../lib/execution/spill.js';

// Derived from this file: the row path has to be as long as a real one for the size
// thresholds below to mean anything.
const REPO_ROOT = path.resolve(new URL('../../', import.meta.url).pathname.replace(/^\//, ''));

const rows = Array.from({ length: 200 }, (_, index) => ({
    line: index + 1,
    path: REPO_ROOT + '/lib/execution/files.js',
    text: 'x'.repeat(70),
}));
const page = { status: 'completed', items: rows, nextOffset: 201 };

test('a page whose rendered text fits does not spill even though its JSON does not', () => {
    assert.ok(estimatedTokens(JSON.stringify(page)) > 3_000, 'the JSON is big enough to matter');
    assert.equal(shouldSpill(page), true, 'the serialized default still spills it');
    assert.equal(shouldSpill(page, () => SPILL_THRESHOLD_TOKENS - 1), false, 'the caller measure wins');
    assert.equal(shouldSpill(page, () => SPILL_THRESHOLD_TOKENS + 1), true, 'and can also say it is too big');
});

test('renderedTokens measures the text the renderer produces, not the envelope', () => {
    const json = estimatedTokens(JSON.stringify(page));
    const rendered = renderedTokens('inspect_local_file', { path: page.items[0].path, offset: 1, limit: 200 }, page);
    assert.ok(rendered > 0, 'the render produced text');
    assert.ok(rendered < json / 2, 'the render counts the path once: ' + rendered + ' vs ' + json);
});

test('the file channel passes the rendered measure into the decision', () => {
    const source = readFileSync(new URL('../../lib/execution/files.js', import.meta.url), 'utf8');
    assert.match(source, /measure: \(value\) => renderedTokens\(tool, args, value\)/u,
        'files.js must hand the renderer-based measure to spillResult');
    assert.match(source, /import \{ renderedTokens, spillResult \} from '\.\/spill\.js'/u,
        'the measure comes from the spill module, not a second implementation');
});

test('a renderer failure is treated as too big, never as too small', () => {
    const broken = { status: 'completed', get items() { throw new Error('boom'); } };
    assert.equal(renderedTokens('inspect_local_file', {}, broken), Number.POSITIVE_INFINITY);
});