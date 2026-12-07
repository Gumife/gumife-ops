// The migration marker has no home in the merged shape (F466), and that is now a decision.
//
// `updatedConfig` reads and writes `configUpdateVersion` on a row body. Only pre-merge per-component
// rows reach it; the merged row resolves through `resolveMergedConfig`, which refuses the marker
// wherever it could be written. If that ever changes, the comment in lib/config-updates.js says what
// has to change with it — this test is what makes the "nowhere" claim executable instead of prose.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LEGACY_FASTCTX_KEYS } from '../../lib/config.js';
import { CONFIG_UPDATE_VERSION, updatedConfig } from '../../lib/config-updates.js';
import { resolveMergedConfig } from '../../lib/settings/merged.js';

const refusal = (body) => {
    try {
        resolveMergedConfig(body);
        return null;
    }
    catch (error) {
        return String(error?.message ?? error);
    }
};

test('the merged shape refuses the marker as a top-level section', () => {
    assert.match(refusal({ configUpdateVersion: CONFIG_UPDATE_VERSION }) ?? '', /unknown section "configUpdateVersion"/u);
});

test('the merged shape refuses the marker inside global', () => {
    assert.match(refusal({ global: { configUpdateVersion: CONFIG_UPDATE_VERSION } }) ?? '', /unknown global key "configUpdateVersion"/u);
});

test('the merged shape refuses the marker inside a preset', () => {
    assert.match(refusal({ presets: { a: { configUpdateVersion: CONFIG_UPDATE_VERSION } } }) ?? '',
        /unknown integration key: configUpdateVersion/u);
});

test('a legacy row still migrates, so the version constant is not dead', () => {
    const raw = { allowSystemShellFallback: true, [LEGACY_FASTCTX_KEYS[0]]: 'stale' };
    const next = updatedConfig(raw);
    assert.equal(next.configUpdateVersion, CONFIG_UPDATE_VERSION);
    assert.equal(next.allowSystemShellFallback, false);
    assert.equal(LEGACY_FASTCTX_KEYS[0] in next, false);
    assert.equal('configUpdateVersion' in raw, false, 'the input row must not be mutated');
});

test('a row already at the current version is returned untouched', () => {
    const raw = { configUpdateVersion: CONFIG_UPDATE_VERSION, allowSystemShellFallback: true };
    assert.equal(updatedConfig(raw), raw);
});
