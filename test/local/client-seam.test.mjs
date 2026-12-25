/**
 * Guards the client seam: the page derives its switches from lib/local/profile.js
 * instead of carrying this fork's deletions.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EXECUTOR_FALLBACK, EXECUTOR_OFFERED, IDENTITY, UNEXPOSED_SWITCHES } from '../../lib/local/profile.js';
import { EXECUTOR_SECTIONS, GLOBAL, GROUPS, ROW_ID, readExecutor, readRowValues } from '../../lib/client/row-schema.js';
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
const flat = (path) => path.join('.');
eq('ROW_ID is the fork identity', ROW_ID, IDENTITY.packageName);
eq('the page offers the four gates', GLOBAL.map(field => flat(field.path)), ['global.bash', 'global.hidePwsh', 'global.hideOfficialTools', 'global.dynamicTools']);
eq('no unexposed switch reaches the page', GLOBAL.filter(field => UNEXPOSED_SWITCHES.some(pair => pair[0] === field.path[0] && pair[1] === field.path[1])).length, 0);
eq('the page lists the four modes plus the feature card', GROUPS.map(group => group.id), ['global', 'minimal', 'standard', 'ptc', 'cordis', 'other']);
eq('the feature card keeps the opt-in switches', GROUPS.at(-1).fields.map(field => flat(field.path)), ['panel.enabled', 'delivery-gate.enabled']);
ok('the delivery gate switch is meant to be on the page', !UNEXPOSED_SWITCHES.some(pair => pair[0] === 'delivery-gate'), 'delivery-gate is listed as unexposed');
ok('the unexposed switches stay off the card', !GROUPS.at(-1).fields.some(field => field.path[0] === 'tui' || flat(field.path) === 'other.pwsh7Link'), 'a fork-hidden switch reached the page');
// The shipped client is a checked-in bundle with no build step behind it, so a
// switch can exist in the source page model and still never reach the UI. That is
// exactly how delivery-gate shipped: parsed by the host, absent from the page.
const bundle = readFileSync(new URL('../../lib/client.js', import.meta.url), 'utf8');
const sourceLocales = readFileSync(new URL('../../lib/client/locales.js', import.meta.url), 'utf8');
for (const group of GROUPS) {
    // Mode cards share one field template, so only their group line is literal.
    if (group.toggle === true) {
        ok(`the bundle renders the ${group.id} card`, bundle.includes(`modeGroup('${group.id}'`), 'missing from lib/client.js');
        continue;
    }
    for (const spec of group.fields) {
        const path = flat(spec.path);
        ok(`the bundle renders ${path}`, bundle.includes(`at('${spec.path[0]}', '${spec.path[1]}')`), 'missing from lib/client.js');
        ok(`the bundle carries both languages for ${spec.label}`, bundle.split(`${spec.label}: '`).length - 1 >= 2, 'a language is missing');
        ok(`the bundle carries both languages for ${spec.hint}`, bundle.split(`${spec.hint}: '`).length - 1 >= 2, 'a language is missing');
        ok(`the source locale table matches ${spec.label}`, sourceLocales.split(`${spec.label}: '`).length - 1 >= 2, 'a rebuild would drop the text');
    }
}
// The save toast used to say the row is reloaded on every save. A hot save does
// not reload, so the sentence has to stay honest, and the bundle's copy of it has
// to agree with the source table or a rebuild would put the lie back.
for (const [tag, text] of [['bundle', bundle], ['source locales', sourceLocales]]) {
    const saved = [...text.matchAll(/saved: '([^']+)'/g)].map(match => match[1]);
    ok(`the ${tag} keeps both save toasts`, saved.length === 2, JSON.stringify(saved));
    ok(`the ${tag} no longer promises a reload on every save`, !saved.some(line => /^Saved\. The host reloaded this row\.$|^已保存，宿主已重新加载此行。$/.test(line)), JSON.stringify(saved));
    ok(`the ${tag} save toast tells value-only saves apart`, saved.some(line => line.includes('Value-only')) && saved.some(line => line.includes('只改取值')), JSON.stringify(saved));
}
eq('the bundle save toast matches the source table', [...bundle.matchAll(/saved: '([^']+)'/g)].map(m => m[1]), [...sourceLocales.matchAll(/saved: '([^']+)'/g)].map(m => m[1]));
eq('the global card reuses the exposed field list', GROUPS[0].fields.map(field => flat(field.path)), GLOBAL.map(field => flat(field.path)));
eq('executor sections drop the retired mode', [...EXECUTOR_SECTIONS], ['minimal', 'standard', 'ptc', 'cordis']);
eq('an unsaved row reads as the fork fallback', readExecutor({}), { engine: EXECUTOR_FALLBACK, path: '' });
eq('the fallback is the payload the runtime resolves', EXECUTOR_FALLBACK, 'niubash');
eq('the offered rungs list the runtime payload beside an explicit MSYS bash', [...EXECUTOR_OFFERED], ['niubash', 'git']);
const pinned = 'C:/Program Files/Git/bin/bash.exe';
eq('an explicit path reads back', readExecutor({ standard: { bashPath: pinned } }), { engine: 'git', path: pinned });
eq('disagreeing modes read as mixed', readExecutor({ standard: { bashPath: pinned }, ptc: { bashPath: 'C:/other/bash.exe' } }), { engine: 'mixed', path: '' });
eq('a legacy niubash pin still reads as niubash', readExecutor({ standard: { bashPath: 'C:/payload/niu.exe' } }), { engine: 'niubash', path: '' });
// Windows is the only platform that ships niu.exe, and its paths use backslashes: the forward-slash
// form above passed while every real saved path fell through to "an explicit git bash".
eq('a niubash pin written with backslashes also reads as niubash', readExecutor({ standard: { bashPath: 'C:\\payload\\niu.exe' } }), { engine: 'niubash', path: '' });
// Older pages saved the preset body one level down, under `options`; the server merges that
// envelope and lets a sibling key win, so the page has to read the same shape or it shows
// defaults (and silently rewrites them) for a preset the operator did configure.
const env = { presets: { enveloped: { options: { profile: 'shell', residentTools: false }, enabled: true } } };
eq('an envelope preset reads its profile', readRowValues(env)['presets.enveloped.files'], false);
eq('an envelope preset keeps its shell profile readable', readRowValues(env)['presets.enveloped.shell'], true);
eq('an envelope preset keeps its toggle', readRowValues(env)['presets.enveloped.enabled'], true);
eq('a sibling key wins over the envelope',
    readRowValues({ presets: { mixed: { options: { profile: 'shell' }, profile: 'native' } } })['presets.mixed.files'], true);
eq('the executor reads a bashPath kept in the envelope',
    readExecutor({ presets: { enveloped: { options: { bashPath: pinned } } } }), { engine: 'git', path: pinned });
const values = readRowValues({});
ok('the draft has the four gates', ['global.bash', 'global.hidePwsh', 'global.hideOfficialTools', 'global.dynamicTools'].every(key => key in values), JSON.stringify(Object.keys(values)));
ok('the draft has no unexposed switch', !('tui.enabled' in values) && !('other.pwsh7Link' in values) && !('global.forceDefaultOpsPtc' in values));
ok('the draft has no retired mode', !Object.keys(values).some(key => key.startsWith('ops-ptc.')));
// The browser bundle is a frozen prebuilt artifact (this fork has no scripts/), so its
// inlined copy of these tables is hand-patched. This block is the guard that keeps that
// copy in agreement with the source seam: it loads the bundle's own row-schema entry.
const bundleText = readFileSync(here + '../../lib/client.js', 'utf8');
let captured;
globalThis.window = { __ModuleLoader__: { load: definition => { captured = definition; } } };
try {
    new Function(bundleText.replace('return load("client/index.js");', 'return load("client/row-schema.js");'))();
}
finally {
    delete globalThis.window;
}
ok('the bundle exposes its row-schema entry', captured !== undefined && typeof captured.factory === 'function');
if (captured !== undefined) {
    const bundled = captured.factory(() => { throw new Error('the bundle required an unexpected module'); });
    eq('bundle ROW_ID matches the source', bundled.ROW_ID, ROW_ID);
    eq('bundle GLOBAL matches the source', bundled.GLOBAL.map(field => flat(field.path)), GLOBAL.map(field => flat(field.path)));
    eq('bundle GROUPS match the source', bundled.GROUPS.map(group => [group.id, group.fields.map(field => flat(field.path))]), GROUPS.map(group => [group.id, group.fields.map(field => flat(field.path))]));
    eq('bundle EXECUTOR_SECTIONS match the source', [...bundled.EXECUTOR_SECTIONS], [...EXECUTOR_SECTIONS]);
    eq('bundle executor fallback matches the source', bundled.readExecutor({}), readExecutor({}));
    eq('bundle explicit path matches the source', bundled.readExecutor({ standard: { bashPath: pinned } }), readExecutor({ standard: { bashPath: pinned } }));
    eq('bundle mixed modes match the source', bundled.readExecutor({ standard: { bashPath: pinned }, ptc: { bashPath: 'C:/other/bash.exe' } }), readExecutor({ standard: { bashPath: pinned }, ptc: { bashPath: 'C:/other/bash.exe' } }));
}
// The bundle used to inline the offered-rung flag; since bin/build-client.mjs bakes the
// sources, it reads the flag from the bundled local/profile.js module instead. Assert the
// seam rather than the inlined constant: a missing map would leave the page throwing on
// require('../local/profile.js') at runtime.
ok('the bundle maps local/profile.js', bundleText.includes('"../local/profile.js":"local/profile.js"'));
ok('the bundle reads the offered rungs from the profile', bundleText.includes("EXECUTOR_OFFERED.includes('niubash')"));
ok('the bundle keeps the Niubash markup', bundleText.includes("t('executorNiubash')"));
    ok('the bundle row-form entry evaluates and exports RowForm', (() => {
        let definition;
        globalThis.window = { __ModuleLoader__: { load: value => { definition = value; } } };
        try {
            new Function(bundleText.replace('return load("client/index.js");', 'return load("client/row-form.js");'))();
            const form = definition.factory(() => ({}));
            return typeof form.RowForm === 'function';
        }
        catch (error) {
            console.error('row-form load failed: ' + String(error && error.message));
            return false;
        }
        finally {
            delete globalThis.window;
        }
    })());
const form = readFileSync(here + '../../lib/client/row-form.js', 'utf8');
ok('the Niubash radio markup is kept, not deleted', form.includes("t('executorNiubash')"));
ok('the Niubash radio is gated by the profile', form.includes("EXECUTOR_OFFERED.includes('niubash')"));
console.log(`client-seam: passed=${passed} failed=${failed}`);
process.exit(failed === 0 ? 0 : 1);