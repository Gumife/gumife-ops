// F306: presetOf used to end at session.header.agentPreset, which is the preset a session was
// CREATED with. A session whose preset was changed later keeps the old id there, and modeOf turns
// that id into a tool surface — so a stale answer mounts a mode the Agent no longer runs. Only live
// sources may answer now; the header is available for diagnosis and for nothing else.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { declaredPreset, hasPresetRegistry, presetOf } from '../../lib/consumer/identity.js';
import { modeOf } from '../../lib/presets/detect.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const context = (services) => ({ get: (name) => services[name] });
const agentOf = (header) => ({ ctx: {}, session: { header } });
const registry = (answer) => ({ composedPreset: () => answer });
const projections = (answer) => ({ stateOf: () => answer });

test('F306 the live registry composition answers first', () => {
    const ctx = context({ agentPresets: registry('ptc'), sessionProjections: projections('native') });
    assert.equal(presetOf(ctx, agentOf({ agentPreset: 'minimal' })), 'ptc');
});

test('F306 the projection answers when the registry stays silent', () => {
    const ctx = context({ agentPresets: registry(undefined), sessionProjections: projections('native') });
    assert.equal(presetOf(ctx, agentOf({ agentPreset: 'ptc' })), 'native');
});

test('F306 a throwing registry does not promote the header', () => {
    const ctx = context({
        agentPresets: { composedPreset: () => { throw new Error('collected generation'); } },
        sessionProjections: projections('native'),
    });
    assert.equal(presetOf(ctx, agentOf({ agentPreset: 'ptc' })), 'native');
    const silent = context({ agentPresets: { composedPreset: () => { throw new Error('collected generation'); } } });
    assert.equal(presetOf(silent, agentOf({ agentPreset: 'ptc' })), undefined, 'a header value is not an answer');
});

test('F306 the header alone never answers', () => {
    const none = context({});
    assert.equal(presetOf(none, agentOf({ agentPreset: 'ptc' })), undefined);
    const silent = context({ agentPresets: registry(undefined), sessionProjections: { stateOf: () => undefined } });
    assert.equal(presetOf(silent, agentOf({ agentPreset: 'ptc' })), undefined);
    const throwing = context({ sessionProjections: { stateOf: () => { throw new Error('unavailable'); } } });
    assert.equal(presetOf(throwing, agentOf({ agentPreset: 'cordis' })), undefined);
});

test('F306 the header is still readable for diagnosis', () => {
    assert.equal(declaredPreset(agentOf({ agentPreset: 'ptc' })), 'ptc');
    assert.equal(declaredPreset(agentOf({})), undefined);
    assert.equal(declaredPreset(agentOf({ agentPreset: '' })), undefined);
    assert.equal(declaredPreset({}), undefined);
});

test('F306 a stale header cannot choose a mode', () => {
    // No preset registry at all: the documented headless policy is Standard, not the header's id.
    assert.equal(modeOf(context({}), agentOf({ agentPreset: 'ptc' })), 'standard');
    // Registry mounted but composing nothing: no mode, rather than the header's mode.
    assert.equal(modeOf(context({ agentPresets: registry(undefined) }), agentOf({ agentPreset: 'ptc' })), undefined);
    // A live answer still selects its mode.
    assert.equal(modeOf(context({ agentPresets: registry('ptc') }), agentOf({ agentPreset: 'minimal' })), 'ptc');
    assert.equal(hasPresetRegistry(context({ agentPresets: registry('ptc') })), true);
    assert.equal(hasPresetRegistry(context({})), false);
});

test('F306 presetOf itself never reads the session header', () => {
    const source = readFileSync(path.join(ROOT, 'lib', 'consumer', 'identity.js'), 'utf8');
    const start = source.indexOf('export function presetOf');
    assert.ok(start > 0, 'presetOf must stay in this module');
    const entry = source.slice(start, source.indexOf('\n}\n', start));
    assert.equal(/header/u.test(entry), false, 'the header read belongs to declaredPreset only');
    // The tiers sit in `resolvePreset`, which `presetOf` delegates to (it also reports which tier
    // answered). The guard follows the answer to where it is decided instead of pinning a shape.
    const resolvedAt = source.indexOf('function resolvePreset');
    assert.ok(resolvedAt > 0, 'the resolver must stay in this module');
    const body = source.slice(resolvedAt, source.indexOf('\n}\n', resolvedAt));
    assert.equal(/header/u.test(body), false, 'the header read belongs to declaredPreset only');
    assert.equal(/sessionProjections/u.test(body), true, 'the projection tier must still be asked');
});
