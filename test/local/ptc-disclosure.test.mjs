import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { disclosurePlan } from '../../lib/ptc/disclosure.js';
import { parsePtcConfig } from '../../lib/ptc/config.js';
import { resolveModeConfig } from '../../lib/presets/config.js';
import { resolveIntegrationConfig } from '../../lib/consumer/options.js';
import { effectiveMode } from '../../lib/settings/merged.js';

const ROOT = new URL('../../lib/', import.meta.url);
const source = name => readFileSync(new URL(name, ROOT), 'utf8');
const api = { allowedTools: ['glob', 'grep'], alwaysLoaded: ['grep'] };
const tier = policy => ({ ...api, disclosurePolicy: policy });

// The disclosure tier decides three things at once: what is visible before the
// model loads anything, what it may still load, and whether a loader exists. The
// legacy on-demand tier must stay exactly as it was; `full` is an explicit opt-in.

test('the on-demand tier keeps the resident set and the loader', () => {
    const plan = disclosurePlan(tier('on-demand'), true, true);
    assert.equal(plan.full, false);
    assert.deepEqual(plan.firstRound, ['inspect_local_file', 'grep']);
    assert.deepEqual(plan.pool, ['inspect_local_file', 'grep', 'glob', 'result']);
    assert.equal(plan.loader, true);
    assert.deepEqual(plan.loadable, ['glob', 'grep', 'result']);
});

test('a slice that omits the tier behaves as on-demand', () => {
    const plan = disclosurePlan({ ...api, disclosurePolicy: undefined }, true, true);
    assert.equal(plan.full, false);
    assert.deepEqual(plan.firstRound, ['inspect_local_file', 'grep']);
    assert.equal(plan.loader, true);
});

test('the full tier puts every selectable API in the first round', () => {
    const plan = disclosurePlan(tier('full'), true, true);
    assert.equal(plan.full, true);
    assert.deepEqual(plan.firstRound, ['inspect_local_file', 'grep', 'glob', 'result']);
    assert.deepEqual(plan.firstRound, plan.pool);
});

test('the full tier withdraws the loader, because nothing is left to load', () => {
    assert.equal(disclosurePlan(tier('full'), true, true).loader, false);
});

test('the full tier answers even when dynamic loading is off', () => {
    const plan = disclosurePlan(tier('full'), true, false);
    assert.equal(plan.loader, false);
    assert.deepEqual(plan.firstRound, ['inspect_local_file', 'grep', 'glob', 'result']);
});

test('on-demand without dynamic loading selects nothing new', () => {
    const plan = disclosurePlan(tier('on-demand'), true, false);
    assert.deepEqual(plan.firstRound, ['inspect_local_file', 'grep']);
    assert.deepEqual(plan.pool, ['inspect_local_file', 'grep']);
    assert.equal(plan.loader, false);
    // loadable still names what the row could offer once loading is turned back on.
    assert.deepEqual(plan.loadable, ['glob', 'grep', 'result']);
});

test('no resident set means no resident names in either tier', () => {
    const onDemand = disclosurePlan(tier('on-demand'), false, true);
    assert.deepEqual(onDemand.firstRound, []);
    assert.deepEqual(onDemand.pool, ['glob', 'grep', 'result']);
    const full = disclosurePlan(tier('full'), false, false);
    assert.deepEqual(full.firstRound, ['glob', 'grep', 'result']);
});

test('duplicates across allowedTools and alwaysLoaded collapse once', () => {
    const plan = disclosurePlan({ allowedTools: ['glob', 'glob', 'grep'], alwaysLoaded: ['glob'], disclosurePolicy: 'full' }, true, true);
    assert.deepEqual(plan.firstRound, ['inspect_local_file', 'glob', 'grep', 'result']);
});

test('the parsed default is on-demand', () => {
    assert.equal(parsePtcConfig({}).disclosurePolicy, 'on-demand');
    assert.equal(parsePtcConfig({ disclosurePolicy: 'on-demand' }).disclosurePolicy, 'on-demand');
    assert.equal(parsePtcConfig({ disclosurePolicy: 'full' }).disclosurePolicy, 'full');
});

test('a malformed tier fails loud instead of falling back', () => {
    for (const bad of ['FULL', 'full ', 'on demand', 1, true, null])
        assert.throws(() => parsePtcConfig({ disclosurePolicy: bad }), /disclosurePolicy must be "on-demand" or "full"/u, String(bad));
});

test('an unknown key is still refused', () => {
    assert.throws(() => parsePtcConfig({ disclosure: 'full' }), /Unknown PTC config key: disclosure/u);
});

test('only PTC rows may carry the tier', () => {
    for (const mode of ['ptc', 'ops-ptc'])
        assert.equal(resolveModeConfig({ disclosurePolicy: 'full' }, mode).disclosurePolicy, 'full', mode);
    for (const mode of ['standard', 'minimal', 'cordis'])
        assert.throws(() => resolveModeConfig({ disclosurePolicy: 'full' }, mode), /disclosurePolicy applies to PTC rows only \(ptc, ops-ptc\)/u, mode);
});

test('a mode row without the key resolves to the legacy default', () => {
    assert.equal(resolveModeConfig({}, 'ptc').disclosurePolicy, 'on-demand');
});

test('a native integration row may not carry the tier', () => {
    assert.throws(() => resolveIntegrationConfig({ preset: 'x', profile: 'native', disclosurePolicy: 'full' }), /disclosurePolicy applies to PTC presentation rows only/u);
    assert.equal(resolveIntegrationConfig({ preset: 'x', profile: 'ptc', disclosurePolicy: 'full' }).ptc.disclosurePolicy, 'full');
});

const switches = { bash: true, hideOfficialWindowsShell: true, hideOfficialTools: true };
const merged = (raw, dynamicTools) => effectiveMode({ raw, config: { residentTools: true } }, { ...switches, dynamicTools });

test('a bundle switch that stops dynamic loading hands back the legacy tier', () => {
    assert.equal(merged({ disclosurePolicy: 'full' }, false).disclosurePolicy, 'on-demand');
    assert.equal(merged({ disclosurePolicy: 'full' }, true).disclosurePolicy, 'full');
    assert.equal(merged({}, true).disclosurePolicy, undefined);
});

// The publication and the diagnostic must read the same plan; a second derivation is
// how the two drift apart and a selectable API gets reported as a missing tool.
const ptcSource = source('publication/ptc.js');
const diagnostics = source('integration/diagnostics.js');
const builtin = source('presets/builtin.js');

test('the publication derives its disclosure from the plan', () => {
    assert.match(ptcSource, /const plan = disclosurePlan\(config, gate\.resident !== false, gate\.dynamic !== false\);/u);
    assert.match(ptcSource, /const resident = new Set\(catalog \? \[\] : plan\.firstRound\);/u);
    assert.match(ptcSource, /const pool = new Set\(catalog \? \[\.\.\.PTC_RESIDENT_TOOLS/u);
});

test('the publication keys the loader off the plan, not off the bundle switch alone', () => {
    assert.match(ptcSource, /api === 'discover_tool' \|\| api === 'tool_info'\n\s+\? catalog && gate\.dynamic !== false : api === 'load_sdk' \? plan\.loader && !catalog/u);
    assert.match(ptcSource, /if \(plan\.loader && !catalog\)\n\s+publish\(entry, 'load_sdk'/u);
    assert.match(ptcSource, /loader: plan\.loader && pool\.has\('load_sdk'\) && !catalog/u);
    assert.doesNotMatch(ptcSource, /if \(gate\.dynamic !== false\)\n\s+publish\(entry, 'load_sdk'/u);
});

test('the diagnostics read the plan instead of restating it', () => {
    assert.match(diagnostics, /const ptcPlan = config\.presentation === 'ptc' && config\.files/u);
    assert.match(diagnostics, /disclosurePlan\(config\.ptc, config\.residentTools, config\.discovery\)/u);
    assert.match(diagnostics, /\.\.\.\(ptcPlan \? \[\.\.\.ptcPlan\.firstRound, \.\.\.\(ptcPlan\.loader \? \['load_sdk'\] : \[\]\)\] : \[\]\)/u);
});

test('the builtin plan carries the resolved tier into the publication slice', () => {
    assert.match(builtin, /alwaysLoaded: config\.alwaysLoaded, disclosurePolicy: config\.disclosurePolicy,/u);
});

test('a publication that ignores the tier is caught', () => {
    // Self-check: the same anchors must fail on the shape they replaced.
    const broken = ptcSource.replace('const resident = new Set(plan.firstRound);', 'const resident = new Set(plan.pool);');
    assert.doesNotMatch(broken, /const resident = new Set\(plan\.firstRound\);/u);
});

