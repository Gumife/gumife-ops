import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveMergedConfig } from '../../lib/settings/merged.js';
import { CONFIG_UPDATE_VERSION, mountRetiredSectionCleanup, stripRetiredSections, updatedConfig } from '../../lib/config-updates.js';
import { IDENTITY } from '../../lib/local/profile.js';

// #1049: a stale `ops-ptc:` section used to reject the whole row, so every ops tool went with it.
// The section is now validated and dropped like the retired FastCtx keys, and config update 3
// removes it from the saved row.

test('a retired preset section no longer unloads the whole row', () => {
    const merged = resolveMergedConfig({ 'ops-ptc': { enabled: true } });
    assert.equal('ops-ptc' in merged, false, 'the retired section must not survive in the resolved object');
    assert.equal(merged.standard.enabled, true, 'the live modes still resolve');
});

test('the retired section body is still validated, so a malformed leftover is loud', () => {
    assert.throws(() => resolveMergedConfig({ 'ops-ptc': 5 }), /ops-ptc must be an object/u);
    assert.throws(() => resolveMergedConfig({ 'ops-ptc': { enabled: 'yes' } }), /ops-ptc\.enabled must be boolean/u);
});

test('a name that is not retired still rejects', () => {
    assert.throws(() => resolveMergedConfig({ 'ops-zzz': {} }), /unknown section "ops-zzz"/u);
});

test('config update 3 drops the leftover section and keeps every other key', () => {
    const next = updatedConfig({
        configUpdateVersion: 2,
        'ops-ptc': { enabled: true },
        standard: { enabled: false },
        global: { bash: false },
    });
    assert.equal('ops-ptc' in next, false);
    assert.deepEqual(next.standard, { enabled: false });
    assert.deepEqual(next.global, { bash: false });
    assert.equal(next.configUpdateVersion, CONFIG_UPDATE_VERSION);
    assert.equal(CONFIG_UPDATE_VERSION, 3);
});

test('stripRetiredSections keeps identity when there is nothing to strip', () => {
    const row = { standard: { enabled: true } };
    assert.equal(stripRetiredSections(row), row);
    const stale = { 'ops-ptc': { enabled: true }, standard: { enabled: true } };
    const stripped = stripRetiredSections(stale);
    assert.notEqual(stripped, stale);
    assert.equal('ops-ptc' in stripped, false);
    assert.deepEqual(stripped.standard, { enabled: true });
});

test('the leftover section is removed from the saved row through the config editor', async () => {
    const writes = [];
    let cleanup;
    const saved = { 'ops-ptc': { enabled: true }, standard: { enabled: false } };
    const entry = { options: { name: IDENTITY.pluginName, config: saved } };
    const ctx = {
        fiber: { entry },
        get: () => ({ edit: async (owned, candidate) => { writes.push(candidate(owned.options.config)); } }),
        effect: (register) => { cleanup = register(); },
        logger: { info: () => { }, warn: () => { } },
    };
    mountRetiredSectionCleanup(ctx, saved);
    // Wait for the deferred write instead of sleeping a fixed 25 ms: under the suite's parallel
// load that sleep lost the race and the case failed only in `npm test`.
    const until = Date.now() + 2000;
    while (writes.length === 0 && Date.now() < until)
        await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(writes.length, 1, 'exactly one write');
    assert.equal('ops-ptc' in writes[0], false);
    assert.deepEqual(writes[0].standard, { enabled: false });
    assert.equal(typeof cleanup, 'function', 'the deferred write is torn down with the row');
});

test('a row without a retired section causes no write', async () => {
    let edits = 0;
    const ctx = {
        fiber: { entry: { options: { name: 'dsh-ops-local' } } },
        get: () => ({ edit: async () => { edits += 1; } }),
        effect: () => { },
        logger: {},
    };
    mountRetiredSectionCleanup(ctx, { standard: { enabled: true } });
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(edits, 0);
});

test('a row already at the current version is returned untouched', () => {
    const row = { configUpdateVersion: CONFIG_UPDATE_VERSION, 'ops-ptc': { enabled: true } };
    assert.equal(updatedConfig(row), row);
});
