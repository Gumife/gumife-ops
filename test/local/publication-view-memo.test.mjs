import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { definitionsOf, resetViewMemo } from '../../lib/publication/registrar.js';

const fakeTools = () => {
    const calls = [];
    const definition = { name: 'ops_read_files' };
    return {
        calls,
        definition,
        definitions(scope) {
            calls.push(scope);
            return [definition];
        },
    };
};

test('one rebuild per scope per epoch', () => {
    resetViewMemo();
    const tools = fakeTools();
    const scope = { id: 'a' };
    const first = definitionsOf(tools, scope);
    const second = definitionsOf(tools, scope);
    assert.equal(tools.calls.length, 1);
    assert.equal(first, second);
});

test('distinct scopes are cached separately', () => {
    resetViewMemo();
    const tools = fakeTools();
    const a = { id: 'a' }, b = { id: 'b' };
    definitionsOf(tools, a);
    definitionsOf(tools, b);
    definitionsOf(tools, a);
    assert.equal(tools.calls.length, 2);
    assert.equal(tools.calls[0], a);
    assert.equal(tools.calls[1], b);
});

test('the root view is cached per epoch', () => {
    resetViewMemo();
    const tools = fakeTools();
    definitionsOf(tools, undefined);
    definitionsOf(tools, undefined);
    assert.equal(tools.calls.length, 1);
    assert.equal(tools.calls[0], undefined);
});

test('resetViewMemo forces a rebuild', () => {
    resetViewMemo();
    const tools = fakeTools();
    const scope = { id: 'a' };
    definitionsOf(tools, scope);
    resetViewMemo();
    definitionsOf(tools, scope);
    assert.equal(tools.calls.length, 2);
});

test('proxies of one service share the memo', () => {
    resetViewMemo();
    const original = {};
    const calls = [];
    const definitions = function (scope) { calls.push(scope); return []; };
    const proxyA = { [Symbol.for('cordis.original')]: original, definitions };
    const proxyB = { [Symbol.for('cordis.original')]: original, definitions };
    const scope = { id: 'a' };
    definitionsOf(proxyA, scope);
    definitionsOf(proxyB, scope);
    assert.equal(calls.length, 1);
});

test('a failing definitions() is not swallowed', () => {
    resetViewMemo();
    const tools = { definitions() { throw new Error('view failed'); } };
    assert.throws(() => definitionsOf(tools, { id: 'a' }), /view failed/);
});

test('the registrar checks existence through the memo and invalidates on dispatch', async () => {
    const source = await readFile(new URL('../../lib/publication/registrar.js', import.meta.url), 'utf8');
    assert.match(source, /definitionsOf\(tools, ancestor\)/);
    assert.doesNotMatch(source, /tools\.definitions\(ancestor\)/);
    assert.match(source, /root\.on\('internal\/dispatch', \(\) => resetViewMemo\(\), \{ global: true, prepend: true \}\)/);
    assert.match(source, /wireViewMemo\(ctx\);/);
    assert.match(source, /Symbol\.for\('cordis\.original'\)/);
});
