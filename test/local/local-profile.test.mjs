/**
 * Guards the local seam layer: every mode table drops the retired preset, a row
 * that still carries its section stays parseable (validated, then dropped, so the
 * tools mount), and this fork's identity strings live in lib/local/ alone.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IDENTITY, POLICIES, REGISTER_RETIRED_PRESETS, RETIRED_COMPONENTS, RETIRED_MODES, keepComponents, keepModes, withoutRetiredModes } from '../../lib/local/profile.js';
import { MODE_IDS, MODE_PRESET } from '../../lib/presets/types.js';
import { MODE_PLANS } from '../../lib/presets/defaults.js';
import { COMPONENTS } from '../../lib/components/defaults.js';
import { FEATURES, MODES, resolveMergedConfig } from '../../lib/settings/merged.js';
import { resolveModeConfig } from '../../lib/presets/config.js';
const here = fileURLToPath(new URL('.', import.meta.url));
let passed = 0;
let failed = 0;
function ok(name, condition, detail) {
    if (condition) {
        passed += 1;
        return;
    }
    failed += 1;
    console.error(`FAIL ${name}${detail === undefined ? '' : `: ${detail}`}`);
}
function eq(name, actual, expected) {
    ok(name, JSON.stringify(actual) === JSON.stringify(expected), `got ${JSON.stringify(actual)}`);
}
const EXPECTED = ['minimal', 'standard', 'ptc', 'cordis'];
eq('MODES drop the retired preset', [...MODE_IDS], EXPECTED);
eq('MODE_PRESET covers exactly the published modes', Object.keys(MODE_PRESET), EXPECTED);
eq('MODE_PLANS covers exactly the published modes', Object.keys(MODE_PLANS), EXPECTED);
eq('MODES is the mode list', [...MODES], EXPECTED);
ok('RETIRED_MODES names ops-ptc', RETIRED_MODES.includes('ops-ptc'));
ok('no section accepts the retired preset', !FEATURES.includes('ops-ptc'));
ok('COMPONENTS drop the retired component', !COMPONENTS.includes('mode-ops-ptc'), COMPONENTS.join(','));
ok('COMPONENTS keep mode-ptc', COMPONENTS.includes('mode-ptc'));
ok('RETIRED_COMPONENTS names mode-ops-ptc', RETIRED_COMPONENTS.includes('mode-ops-ptc'));
eq('keepModes drops retired ids', keepModes(['minimal', 'ops-ptc', 'ptc']), ['minimal', 'ptc']);
eq('keepComponents drops retired ids', keepComponents(['mode-ptc', 'mode-ops-ptc']), ['mode-ptc']);
eq('withoutRetiredModes drops retired keys', Object.keys(withoutRetiredModes({ minimal: 1, 'ops-ptc': 2, ptc: 3 })), ['minimal', 'ptc']);
const merged = resolveMergedConfig({});
ok('resolved config has no retired section', merged['ops-ptc'] === undefined);
ok('upstream forceDefaultOpsPtc key stays accepted', merged.global.forceDefaultOpsPtc === true, JSON.stringify(merged.global));
ok('upstream forceDefaultOpsPtc key accepts false', resolveMergedConfig({ global: { forceDefaultOpsPtc: false } }).global.forceDefaultOpsPtc === false);
// An upstream-compatible row can still carry the section (the file header's promise). The name
// is tolerated so the row keeps its tools, the body is validated exactly like a live mode, and
// the entry never reaches the resolved object; config update 3 removes it from the saved row.
ok('retired preset section is tolerated, validated and dropped', (() => {
    const tolerated = resolveMergedConfig({ 'ops-ptc': { enabled: true } });
    if ('ops-ptc' in tolerated)
        return false;
    try {
        resolveMergedConfig({ 'ops-ptc': 5 });
        return false;
    }
    catch {
        return true;
    }
})());
ok('guidance defaults on for ptc', resolveModeConfig({}, 'ptc').batchingGuidance === true);
ok('guidance defaults on for standard', resolveModeConfig({}, 'standard').batchingGuidance === true);
ok('guidance defaults off for minimal', resolveModeConfig({}, 'minimal').batchingGuidance === false);
ok('guidance switch still overrides', resolveModeConfig({ batchingGuidance: false }, 'ptc').batchingGuidance === false);
ok('explicit guidance switch still wins on minimal', resolveModeConfig({ batchingGuidance: true }, 'minimal').batchingGuidance === true);
ok('the profile retires the preset registration', REGISTER_RETIRED_PRESETS === false);
ok('identity matches package.json', JSON.parse(readFileSync(path.join(here, '../../package.json'), 'utf8')).name === IDENTITY.packageName);
ok('identity matches dsh-plugin.json', JSON.parse(readFileSync(path.join(here, '../../dsh-plugin.json'), 'utf8')).name === IDENTITY.packageName);
ok('batching policy is the declared function', POLICIES.batchingGuidance('ops-ptc') === true && POLICIES.batchingGuidance('minimal') === false);
const libRoot = path.join(here, '../../lib');
function walk(dir) {
    return readdirSync(dir).flatMap(entry => {
        const full = path.join(dir, entry);
        return statSync(full).isDirectory() ? walk(full) : [full];
    });
}
const offenders = walk(libRoot)
    .filter(file => file.endsWith('.js') || file.endsWith('.d.ts'))
    .filter(file => {
    const rel = path.relative(libRoot, file).split(path.sep).join('/');
    // The profile module owns the literals. The client bundle and the client sources under
    // lib/client/ still inline their own copy of the package name; identity-consistency.test.mjs
    // is what keeps those copies equal to the package name, so the exemption stays narrow.
    return !rel.startsWith('local/') && rel !== 'client.js' && !rel.startsWith('client/');
})
    .filter(file => readFileSync(file, 'utf8').includes(IDENTITY.packageName));
ok('identity literals are confined to lib/local', offenders.length === 0, offenders.join(', '));
console.log(`local-profile-seams: passed=${passed} failed=${failed}`);
process.exit(failed === 0 ? 0 : 1);