/** Port of the upstream rc5 batch that carries no behavioural surprise: listener scoping (#1044),
 *  reversible-escape disclosure (#939) and the revoked/deferred publication verdicts (#968/#997). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compactRanges } from '../../lib/projections/native/ranges.js';
import { acquireResultAdmission } from '../../lib/publication/result-admission.js';

const source = async (relative) => readFile(new URL('../../' + relative, import.meta.url), 'utf8');
const occurrences = (text, needle) => text.split(needle).length - 1;

const item = (text, line, extra = {}) => ({ path: 'C:/x/a.txt', line, text, ...extra });
const readValue = (lines) => ({
    status: 'completed', truncated: false, failed: 0, pending: 0, total: 1, nextIndex: 1,
    items: [{ status: 'completed', truncated: false, failed: 0, path: 'C:/x/a.txt',
        revision: 'a'.repeat(64), lineCount: lines.length, nextOffset: 1 + lines.length,
        complete: true, items: lines }],
});
const inputFor = () => ({ files: [{ path: 'C:/x/a.txt', offset: 1, limit: 3 }] });

test('result admission subscribes on the caller context with global, never only on the root', async () => {
    const text = await source('lib/publication/result-admission.js');
    assert.match(text, /ctx\.on\('system-prompt\/change', \(\) => \{ owned\.bump\(\); \}, \{ global: true \}\)/);
    assert.match(text, /ctx\.on\('tools\/execute', async \(exec, next\) => \{/);
    assert.match(text, /\}, \{ global: true \}\);/);
    assert.equal(occurrences(text, 'root.on('), 0, 'a root-only subscription is what dsh-tui refuses from an activation');
    assert.match(text, /bump\(\) \{ \+\+revision; \}/, 'the revision writer is shared, the listeners are per acquire');
});

test('each acquire owns its listeners and dispose releases exactly those', () => {
    const live = new Set();
    const ctx = {
        get: () => undefined,
        on: (name, handler, options) => {
            assert.equal(options?.global, true, 'every subscription keeps root-level dispatch');
            const record = { name, handler };
            live.add(record);
            return () => live.delete(record);
        },
    };
    const first = acquireResultAdmission(ctx);
    assert.equal(live.size, 2);
    const second = acquireResultAdmission(ctx);
    assert.equal(live.size, 4, 'the second acquire adds its own pair instead of reusing root listeners');
    first.dispose();
    assert.equal(live.size, 2, 'disposing one ref releases only that ref');
    second.dispose();
    assert.equal(live.size, 0);
});

test('authorize refuses without a live parent even when a prompt exists', async () => {
    const ctx = { get: () => ({ probe: true }), on: () => () => {} };
    const admission = acquireResultAdmission(ctx);
    assert.equal(await admission.authorize({ parent: undefined }), undefined);
    admission.dispose();
});

test('every native read-dedup subscription keeps root-level dispatch', async () => {
    const text = await source('lib/projections/native/read-dedup.js');
    assert.equal(occurrences(text, 'ctx.on('), 5);
    assert.equal(occurrences(text, 'global: true'), 5, 'a missed listener stops deduping after the first scope boundary');
    assert.equal(occurrences(text, 'root.on('), 0);
});

test('compact ranges disclose reversible escapes once for the whole result', () => {
    const plain = compactRanges(inputFor(), readValue([item('ok', 1), item('fine', 2), item('done', 3)]));
    assert.ok(Array.isArray(plain));
    assert.equal(plain.some(line => line.includes('reversible escapes')), false);
    const escaped = compactRanges(inputFor(), readValue([item('ok', 1), item('tab' + String.fromCharCode(9) + 'here', 2), item('done', 3)]));
    assert.ok(Array.isArray(escaped));
    const notice = escaped.find(line => line.includes('reversible escapes'));
    assert.ok(notice, 'a rendered escape must be announced');
    assert.match(notice, /^\[Notice: 1 rendered line\(s\) use reversible escapes; ops_edit_file matches oldText as raw bytes first, then as this displayed form decoded\.\]$/);
    assert.equal(escaped.at(-1), '[Notice: 1/1 requested ranges returned.]', 'the escape notice precedes the coverage notice');
});

test('a rejected call distinguishes revoked grants from never-available ones', async () => {
    const text = await source('lib/publication/registrar.js');
    assert.match(text, /code === 'PUBLICATION_GRANT_REVOKED'/);
    assert.match(text, /Publication grants for this agent have been revoked and cannot serve this call; reassembly cannot reinstate them\./);
    assert.match(text, /const everEntitled = new WeakSet\(\);/);
    assert.match(text, /if \(captured\.entitled\)[\s\S]{0,60}everEntitled\.add\(captured\.agent\);/);
    assert.match(text, /everEntitled\.has\(exec\.agent\) \? 'PUBLICATION_GRANT_REVOKED' : 'PUBLICATION_GRANT_UNAVAILABLE'/);
});

test('a deferred advisor explains the pool instead of returning a dead end', async () => {
    const text = await source('lib/publication/registrar.js');
    assert.match(text, /typeof advisor\.deferred !== 'function'/);
    assert.match(text, /const outcome = advisor\.deferred\(\);/);
    assert.match(text, /if \(outcome !== undefined && 'error' in outcome\)[\s\S]{0,40}return outcome;/);
    const deferredBody = text.slice(text.indexOf('if (!matching.length) {'), text.indexOf("return denied(everEntitled.has"));
    assert.match(deferredBody, /catch \{/, 'one unavailable advisor must not mask later grants');
});

