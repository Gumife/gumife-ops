import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { rootOf } from '../../lib/adapter/dsh/root.js';

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log('ok ' + name); };
const ROOT = Symbol.for('cordis.root');

check('Cordis 4.2 symbol key wins', () => {
    const root = { kind: 'modern' };
    const ctx = { [ROOT]: root };
    assert.strictEqual(rootOf(ctx), root);
});

check('Cordis 4.1 legacy ctx.root still works', () => {
    const root = { kind: 'legacy' };
    const ctx = { root };
    assert.strictEqual(rootOf(ctx), root);
});

check('symbol takes precedence when both exist', () => {
    const modern = { kind: 'modern' };
    const legacy = { kind: 'legacy' };
    assert.strictEqual(rootOf({ [ROOT]: modern, root: legacy }), modern);
});

check('no root at all returns the context itself', () => {
    const ctx = { kind: 'bare' };
    assert.strictEqual(rootOf(ctx), ctx);
});

check('a throwing legacy getter (4.2 guard) does not escape', () => {
    const ctx = {};
    Object.defineProperty(ctx, 'root', { get() { throw new Error('cannot get property "root" without inject'); } });
    assert.strictEqual(rootOf(ctx), ctx);
});

check('symbol wins even when legacy getter throws', () => {
    const root = { kind: 'modern' };
    const ctx = { [ROOT]: root };
    Object.defineProperty(ctx, 'root', { get() { throw new Error('cannot get property "root" without inject'); } });
    assert.strictEqual(rootOf(ctx), root);
});

check('inherited legacy property is accepted', () => {
    const root = { kind: 'inherited' };
    const proto = { root };
    const ctx = Object.create(proto);
    assert.strictEqual(rootOf(ctx), root);
});

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const lib = path.join(here, '../../lib');
const files = [
  'consumer/registry.js','discovery/observations.js','discovery/providers.js',
  'execution/files.js','execution/jobs.js','kernel/result-lifecycle.js',
  'kernel/result-storage.js','presets/registry.js','projections/native/runtime.js',
  'publication/ownership.js','publication/providers.js','publication/reentry.js',
  'publication/registrar.js','publication/result-admission.js',
];

check('every consumer imports rootOf', () => {
    for (const f of files) {
        const text = fs.readFileSync(path.join(lib, f), 'utf8');
        assert.match(text, /import \{ rootOf \} from /, f + ' must import rootOf');
    }
});

check('no consumer keeps a bare ctx.root ?? ctx', () => {
    for (const f of files) {
        const text = fs.readFileSync(path.join(lib, f), 'utf8');
        assert.doesNotMatch(text, /ctx\.root \?\? ctx/, f + ' still has the old root read');
    }
});

console.log('passed ' + passed);
