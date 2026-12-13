// The three failures of the 0.3.0 upgrade had one shape: a feature module read host internals
// and turned "cannot tell" into "not there". Every such read now goes through
// lib/adapter/dsh/host-capabilities.js, and this file makes that a gate instead of a habit.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { definitionVisible, entryListed, hostShape, matchesDefinition, resolvedEntry } from '../../lib/adapter/dsh/host-capabilities.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const ADAPTER = path.join(ROOT, 'lib', 'adapter', 'dsh');
const walk = (dir) => readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : (full.endsWith('.js') ? [full] : []);
});

// Reads of the removed 0.2.x registry shape. Each one broke us once already: `executable`
// refused every published call, `definitions`/`resolve` threw on the new registry, and the
// captured set quietly turned "no evidence" into "stale".
const FORBIDDEN = [/tools\.executable\(/, /tools\.definitions\(/, /tools\.resolve\(/, /tools\.schemas\(/];

test('host registry internals are read in exactly one module', () => {
    const offenders = [];
    for (const file of walk(path.join(ROOT, 'lib'))) {
        if (path.dirname(file) === ADAPTER)
            continue;
        const text = readFileSync(file, 'utf8');
        for (const pattern of FORBIDDEN)
            if (pattern.test(text))
                offenders.push(path.relative(ROOT, file).replace(/\\/g, '/') + ' matches ' + pattern);
    }
    assert.deepEqual(offenders, [], 'route the read through lib/adapter/dsh/host-capabilities.js');
});

test('the shape question reports only what the host actually exposes', () => {
    assert.deepEqual(hostShape(undefined), { captured: false, entries: false, enumerable: false });
    assert.deepEqual(hostShape({ get() {}, getAll() {} }), { captured: false, entries: true, enumerable: true });
    assert.deepEqual(hostShape({ executable() {} }), { captured: true, entries: false, enumerable: false });
});

test('a captured set still proves identity exactly', () => {
    const definition = { name: 'ops_stat' };
    const tools = { executable: (name, agent, toolSet) => (toolSet === 'set' ? definition : { name }) };
    assert.equal(matchesDefinition({ tools, agent: {}, toolSet: 'set', name: 'ops_stat', definition }), true);
    assert.equal(matchesDefinition({ tools, agent: {}, toolSet: 'other', name: 'ops_stat', definition }), false);
});

test('an executable that throws refuses instead of guessing', () => {
    const tools = { executable() { throw new Error('registry closed'); } };
    assert.equal(matchesDefinition({ tools, agent: {}, toolSet: 'set', name: 'ops_stat', definition: {} }), false);
});

test('without a captured set there is nothing left to disprove', () => {
    const tools = { get() {}, getAll() {} };
    assert.equal(matchesDefinition({ tools, agent: {}, name: 'ops_stat', definition: {} }), true,
        'the host dispatches only declared names, so refusing here refuses every publication');
    assert.equal(matchesDefinition({ tools, agent: {}, toolSet: undefined, name: 'ops_stat', definition: {} }), true);
});

test('an unanswerable visibility probe stays silent instead of inventing absence', () => {
    assert.equal(definitionVisible(undefined, {}, 'ops_bash'), undefined);
    assert.equal(definitionVisible({ getAll() {} }, {}, 'ops_bash'), undefined, 'bindings are not entries');
    assert.equal(definitionVisible({ get: () => ({ name: 'ops_bash' }) }, {}, 'ops_bash'), true);
    assert.equal(definitionVisible({ get: () => undefined }, {}, 'ops_bash'), false);
    assert.equal(definitionVisible({ get() { throw new Error('closed'); } }, {}, 'ops_bash'), undefined);
});

test('entry lookups speak for the host catalogue only', () => {
    assert.equal(entryListed({ get: () => ({ name: 'bash' }) }, {}, 'bash'), true);
    assert.equal(entryListed({ get: () => null }, {}, 'bash'), false);
    assert.equal(entryListed({}, {}, 'bash'), undefined);
    assert.equal(resolvedEntry({ get: () => ({ name: 'bash' }) }, {}, 'bash')?.name, 'bash');
    assert.equal(resolvedEntry({ executable: () => ({ name: 'bash' }) }, {}, 'bash', 'set')?.name, 'bash');
    assert.equal(resolvedEntry({ executable: () => undefined, get: () => ({ name: 'other' }) }, {}, 'bash', 'set'), undefined,
        'a captured set answers for itself and is not second-guessed by get()');
});
