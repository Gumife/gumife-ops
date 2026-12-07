import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveMergedConfig } from '../../lib/settings/merged.js';

// #F28: the page reads `presets.<id>.profile` flat and writes one sibling key per switch. Over an
// old row that still holds the `{options:{...}}` envelope, the first save used to produce a mixed
// shape, and the all-or-nothing unwrap handed it to the integration validator, which rejected
// "options" and unloaded the whole row. Every case here is about that save not costing the tools.

const resolve = (presets) => resolveMergedConfig({ presets });

test('the flat shape the page writes is accepted', () => {
    const { presets } = resolve({ a: { profile: 'native', shell: true } });
    assert.deepEqual(presets.a.options, { preset: 'a', profile: 'native', shell: true });
});

test('the envelope shape older rows carry is still accepted', () => {
    const { presets } = resolve({ a: { options: { profile: 'ptc' } } });
    assert.equal(presets.a.options.profile, 'ptc');
    assert.equal('options' in presets.a.options, false, 'the envelope key must not survive into the options');
});

test('a mixed shape is accepted and the sibling wins over the stale envelope', () => {
    const { presets } = resolve({ a: { options: { profile: 'ptc', shell: false }, shell: true } });
    assert.equal(presets.a.options.profile, 'ptc', 'the envelope still supplies what the page cannot see');
    assert.equal(presets.a.options.shell, true, 'the sibling is the newest edit and must win');
});

test('a page toggle written beside an envelope is accepted', () => {
    // `groupsFor` gives every custom preset a toggle at `presets.<id>.enabled`.
    const { presets } = resolve({ a: { options: { profile: 'ptc' }, enabled: false } });
    assert.equal(presets.a.options.enabled, false);
    assert.equal(presets.a.options.profile, 'ptc');
});

test('a doubled envelope is tolerated once, not recursively forever', () => {
    const { presets } = resolve({ a: { options: { options: { profile: 'native' } } } });
    assert.equal(presets.a.options.profile, 'native');
});

test('exactly one preset can be an envelope while another stays flat', () => {
    const { presets } = resolve({ a: { options: { profile: 'ptc' } }, b: { profile: 'native', shell: true } });
    assert.equal(presets.a.options.profile, 'ptc');
    assert.equal(presets.b.options.shell, true);
    assert.equal('options' in presets.b.options, false);
});

test('a malformed envelope is still loud', () => {
    assert.throws(() => resolve({ a: { options: 5 } }), /presets\.a\.options must be an object/u);
    assert.throws(() => resolve({ a: { options: { options: 'x' } } }), /presets\.a\.options must be an object/u);
});

test('the shapes that were already loud stay loud', () => {
    assert.throws(() => resolveMergedConfig({ presets: 5 }), /presets must be an object/u);
    assert.throws(() => resolve({ a: { preset: 'x' } }), /uses its map key as identity/u);
    assert.throws(() => resolve({ a: { nope: 1 } }), /unknown integration key: nope/u);
    assert.throws(() => resolve({ a: 'flat' }), /presets\.a must be an object/u);
});

test('the exact accident path is now survivable end to end', () => {
    // 1. An old row: envelope, page shows defaults because it reads the flat keys (#F28).
    const saved = { presets: { a: { options: { profile: 'ptc' } } } };
    // 2. The operator flips one switch; `changedFields` emits {op:'set', path:['presets','a','shell']}.
    const draft = structuredClone(saved);
    draft.presets.a.shell = true;
    // 3. The mixed row must load with the tools intact, and the flip must be the value in force.
    const merged = resolveMergedConfig(draft);
    assert.equal(merged.presets.a.options.shell, true);
    assert.equal(merged.presets.a.options.profile, 'ptc');
});
