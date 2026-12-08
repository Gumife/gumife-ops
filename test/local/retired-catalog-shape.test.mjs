// Upstream 4f52b3ac turned ops-ptc into the compact JSON directory preset. This fork
// retires that preset (lib/local/profile.js), so the catalog surface never mounts: the
// upstream files stay for merges, and this test pins both the shape and the fact that
// no live plan can reach it. Reviving the preset means deleting the retire entry and
// restoring the card — then this gate has to be rewritten on purpose.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = (rel) => readFileSync(join(root, rel), 'utf8');
const { MODE_PLANS } = await import('../../lib/presets/defaults.js');
const { MODE_IDS } = await import('../../lib/presets/types.js');
const { RETIRED_MODES, REGISTER_RETIRED_PRESETS } = await import('../../lib/local/profile.js');
const { GROUPS } = await import('../../lib/client/row-schema.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

const liveCatalogPlans = (plans) => Object.keys(plans).filter((id) => plans[id]?.typedDiscovery === true);

console.log('the catalog preset stays retired');
{
    check('ops-ptc is a retired mode', RETIRED_MODES.includes('ops-ptc'), RETIRED_MODES.join(','));
    check('the fork does not register a retired preset', REGISTER_RETIRED_PRESETS === false);
    check('no live mode id is ops-ptc', !MODE_IDS.includes('ops-ptc'), MODE_IDS.join(','));
    check('MODE_PLANS has no ops-ptc entry', MODE_PLANS['ops-ptc'] === undefined);
    check('no live plan reaches the JSON directory', liveCatalogPlans(MODE_PLANS).length === 0, liveCatalogPlans(MODE_PLANS).join(','));
    check('the gate notices a plan that would reach it', JSON.stringify(liveCatalogPlans({ ptc: { typedDiscovery: true }, minimal: {} })) === '["ptc"]');
}

console.log('the upstream files keep the compact shape');
{
    const plans = source('lib/presets/defaults.js');
    const row = plans.split('\n').find((line) => line.trimStart().startsWith("'ops-ptc':")) ?? '';
    check('the plan publishes no separate Bash tool', row.includes('shell: false'), row);
    check('the plan still marks the catalog surface', row.includes('typedDiscovery: true'), row);

    const register = source('lib/presets/ops-ptc/register.js');
    const keep = ['persona', 'agent-instructions', 'time-context', 'tool-executor-ptc'];
    check('the preset keeps only the four compact plugins', keep.every((id) => register.includes(`'${id}'`)));
    check('a definition without the PTC executor is refused', register.includes("throw new Error('PTC executor is missing')"));
    check('the filtered plugin list is what gets registered', register.includes('registry.register({ ...definition, plugins })'));
}

console.log('the row page exposes one gate');
{
    const merged = source('lib/settings/merged.js');
    const start = merged.indexOf("if (mode === 'ops-ptc')");
    const end = start === -1 ? -1 : merged.indexOf('\n    return { type: \'object\'', start);
    const block = start === -1 || end === -1 ? '' : merged.slice(start, end);
    check('the settings row has an ops-ptc branch', start !== -1);
    check('the branch keeps the apply switch', block.includes('enabled: boolean'));
    check('the branch keeps the directory gate', block.includes("dynamicTools: boolean('Publish the JSON tool directory"));
    check('the branch drops resident tools, Bash and disclosure', !/residentTools|bashPath|disclosurePolicy/u.test(block));

    const schema = source('lib/client/row-schema.js');
    check('the client field template has the ops-ptc branch', schema.includes("section === 'ops-ptc'"));
    check('the OPS PTC group is rendered with resident tools off', schema.includes("modeGroup('ops-ptc', 'featureOpsPtc', 'featureOpsPtcHint', false)"));
    const defaults = schema.split('\n').find((line) => line.includes("'ops-ptc.enabled'")) ?? '';
    check('the draft defaults keep the two remaining switches', defaults.includes("'ops-ptc.dynamicTools'") && defaults.includes("'ops-ptc.hideOfficialTools'"));
    check('the draft defaults drop Bash and PowerShell', !defaults.includes("'ops-ptc.bash'") && !defaults.includes("'ops-ptc.pwsh"));
    check('the page filters the card out while retired', !GROUPS.some((group) => group.id === 'ops-ptc'));
}

console.log('the text names the JSON directory, not batching');
{
    const locales = source('lib/client/locales.js');
    const bundle = source('lib/client.js');
    for (const [label, hint] of [['OPS PTC preset', 'Publishes only the JSON tool directory first'], ['OPS PTC 预设', '首轮只发布 JSON 工具目录']]) {
        check(`the source carries ${label}`, locales.includes(label) && locales.includes(hint));
        check(`the bundle carries ${label}`, bundle.includes(label) && bundle.includes(hint));
    }
    // The bundle now bakes the sources, so the retired branch is *declared* there and dropped
    // at load time by keepGroups. Ask the bundle what it renders; a text search would have to
    // fail for keeping the upstream branch, which is the structure merges depend on.
    let captured;
    globalThis.window = { __ModuleLoader__: { load: (definition) => { captured = definition; } } };
    let bundleGroups = null;
    try {
        new Function(bundle.replace('return load("client/index.js");', 'return load("client/row-schema.js");'))();
        bundleGroups = captured?.factory(() => ({})).GROUPS ?? null;
    }
    finally {
        delete globalThis.window;
    }
    check('the bundle drops the retired card at load time',
        Array.isArray(bundleGroups) && !bundleGroups.some((group) => group.id === 'ops-ptc'),
        bundleGroups === null ? 'the bundle row-schema module did not evaluate' : 'rendered ids: ' + bundleGroups.map((group) => group.id).join(','));
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
