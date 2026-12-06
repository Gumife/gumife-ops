import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { ConfigError } from '../../lib/config-error.js';
import { parsePtcConfig } from '../../lib/ptc/config.js';
import { resolveModeConfig } from '../../lib/presets/config.js';
import { loadReceipt, schemaBudget } from '../../lib/ptc/budget.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(here, '..', '..', rel), 'utf8');

test('no ceiling keeps the loader unlimited', () => {
    assert.deepEqual(schemaBudget({ loadedChars: 100, addChars: 50 }), { allowed: true, after: 150 });
    assert.deepEqual(schemaBudget({ loadedChars: 100, addChars: 50, maxLoadedChars: 0 }), { allowed: true, after: 150 });
});

test('a ceiling admits exactly up to the limit and refuses beyond it', () => {
    assert.deepEqual(schemaBudget({ loadedChars: 100, addChars: 50, maxLoadedChars: 150 }), { allowed: true, after: 150, limit: 150 });
    assert.deepEqual(schemaBudget({ loadedChars: 100, addChars: 51, maxLoadedChars: 150 }), { allowed: false, after: 151, limit: 150 });
});

test('negative inputs cannot buy budget', () => {
    assert.deepEqual(schemaBudget({ loadedChars: -20, addChars: -5, maxLoadedChars: 10 }), { allowed: true, after: 0, limit: 10 });
});

test('maxLoadedChars accepts a positive whole number of characters', () => {
    assert.equal(parsePtcConfig({ maxLoadedChars: 12000 }).maxLoadedChars, 12000);
    assert.equal(parsePtcConfig({ maxLoadedChars: 1000000 }).maxLoadedChars, 1000000);
});

test('zero or absent means off', () => {
    assert.equal(parsePtcConfig({ maxLoadedChars: 0 }).maxLoadedChars, undefined);
    assert.equal(parsePtcConfig({}).maxLoadedChars, undefined);
});

test('malformed budgets are configuration errors', () => {
    for (const bad of [-1, 1.5, '100', 1000001, NaN, Infinity])
        assert.throws(() => parsePtcConfig({ maxLoadedChars: bad }), ConfigError, String(bad));
});

test('the key belongs to PTC rows only', () => {
    assert.equal(resolveModeConfig({ maxLoadedChars: 500 }, 'ptc').maxLoadedChars, 500);
    assert.equal(resolveModeConfig({ maxLoadedChars: 500 }, 'ops-ptc').maxLoadedChars, 500);
    assert.throws(() => resolveModeConfig({ maxLoadedChars: 500 }, 'standard'), ConfigError);
    assert.throws(() => resolveModeConfig({ maxLoadedChars: 500 }, 'minimal'), ConfigError);
});

test('the loader checks the budget before it queues anything', () => {
    const source = read('lib/publication/ptc.js');
    const budget = source.indexOf('schemaBudget({');
    const queue = source.indexOf('entry.pending.set(name, !unloading)');
    assert.notEqual(budget, -1, 'the loader asks for a verdict');
    assert.ok(budget < queue, 'a refused load must not reach the pending set');
    assert.match(source, /Release an API with unload: true first, or raise ptc\.maxLoadedChars/u);
    assert.match(source, /loadReceipt\(verdict\)/u);
});

test('the resolved preset hands the budget to the publication layer', () => {
    assert.match(read('lib/presets/builtin.js'), /maxLoadedChars: config\.maxLoadedChars/u);
    assert.match(read('lib/presets/config.js'), /maxLoadedChars: api\.maxLoadedChars/u);
});

test('a receipt contributes no key when no ceiling is configured', () => {
    assert.deepEqual(loadReceipt(undefined), {});
    assert.deepEqual(loadReceipt({ allowed: true, after: 900 }), {}, 'an absent limit adds nothing');
    assert.deepEqual(loadReceipt({ allowed: true, after: 900, limit: 1200 }), { loadedChars: 900, maxLoadedChars: 1200 });
});

test('no undefined value reaches the host receipt', () => {
    const source = read('lib/publication/ptc.js');
    assert.doesNotMatch(source, /maxLoadedChars: verdict\.limit/u, 'the fields come from loadReceipt');
    assert.match(source, /loadReceipt\(verdict\)/u);
});
