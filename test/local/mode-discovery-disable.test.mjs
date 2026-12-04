import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { modeDiscovery } from '../../lib/presets/builtin.js';

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(here, '..', '..', 'lib/presets/builtin.js'), 'utf8');
const OLD_EXPRESSION = /discovery: plan\.ptc \? config\.dynamicTools : options\.discovery !== undefined/u;

const native = { ptc: false };
const ptc = { ptc: true };

test('a disabled native row publishes no discovery entry', () => {
    assert.equal(modeDiscovery({ enabled: false, plan: native, config: {}, native: { enabled: true }, provided: true }), false);
});

test('a disabled PTC row publishes no discovery entry either', () => {
    assert.equal(modeDiscovery({ enabled: false, plan: ptc, config: { dynamicTools: true }, native: { enabled: true }, provided: true }), false);
});

test('an enabled native row with the discovery row on publishes it', () => {
    assert.equal(modeDiscovery({ enabled: true, plan: native, config: {}, native: { enabled: true }, provided: true }), true);
    assert.equal(modeDiscovery({ enabled: true, plan: native, config: {}, native: { enabled: true }, provided: true, dynamic: true }), true);
});

test('an enabled native row with the discovery row off publishes nothing', () => {
    assert.equal(modeDiscovery({ enabled: true, plan: native, config: {}, native: { enabled: false }, provided: true }), false);
});

test('an enabled native row the caller gave no discovery row publishes nothing', () => {
    assert.equal(modeDiscovery({ enabled: true, plan: native, config: {}, native: { enabled: true }, provided: false }), false);
    assert.equal(modeDiscovery({ enabled: true, plan: native, config: {}, native: { enabled: true } }), false);
});

test('the dynamic override still turns an enabled native row off', () => {
    assert.equal(modeDiscovery({ enabled: true, plan: native, config: {}, native: { enabled: true }, provided: true, dynamic: false }), false);
});

test('a PTC row reads its own dynamicTools switch, not the discovery row', () => {
    assert.equal(modeDiscovery({ enabled: true, plan: ptc, config: { dynamicTools: true }, native: { enabled: false }, provided: false }), true);
    assert.equal(modeDiscovery({ enabled: true, plan: ptc, config: { dynamicTools: false }, native: { enabled: true }, provided: true }), false);
});

test('an absent enabled flag never publishes (only an explicit true does)', () => {
    assert.equal(modeDiscovery({ plan: native, config: {}, native: { enabled: true }, provided: true }), false);
    assert.equal(modeDiscovery({ enabled: 'yes', plan: native, config: {}, native: { enabled: true }, provided: true }), false);
});

test('the mode row now threads its own enabled flag into discovery', () => {
    assert.match(SOURCE, /discovery: modeDiscovery\(\{ enabled, plan, config, native: discovery, provided: options\.discovery !== undefined, dynamic: options\.dynamic \}\)/u);
    assert.doesNotMatch(SOURCE, OLD_EXPRESSION, 'the ungated ternary is gone');
});

test('the neighbouring publications stay gated on enabled', () => {
    assert.match(SOURCE, /files: enabled && \(plan\.nativeFiles \|\| plan\.ptc\)/u);
    assert.match(SOURCE, /shell: enabled && plan\.shell && config\.bash && process\.platform === 'win32'/u);
    assert.match(SOURCE, /residentTools: enabled && config\.residentTools/u);
    assert.match(SOURCE, /replaceOfficial: enabled && \(config\.hideOfficialTools \|\| config\.hidePwsh\)/u);
});

test('the gate is not vacuous: the old expression is what it rejects', () => {
    const old = 'discovery: plan.ptc ? config.dynamicTools : options.discovery !== undefined && options.dynamic !== false && discovery.enabled,';
    assert.match(old, OLD_EXPRESSION);
    assert.doesNotMatch(SOURCE, OLD_EXPRESSION);
});
