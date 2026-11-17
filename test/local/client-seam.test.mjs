/**
 * Guards the client seam: the page derives its switches from lib/local/profile.js
 * instead of carrying this fork's deletions.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EXECUTOR_FALLBACK, EXECUTOR_OFFERED, UNEXPOSED_SWITCHES } from '../../lib/local/profile.js';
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
eq('ROW_ID is the fork identity', ROW_ID, 'dsh-ops-local');
eq('the page offers the four gates', GLOBAL.map(field => flat(field.path)), ['global.bash', 'global.hidePwsh', 'global.hideOfficialTools', 'global.dynamicTools']);
eq('no unexposed switch reaches the page', GLOBAL.filter(field => UNEXPOSED_SWITCHES.some(pair => pair[0] === field.path[0] && pair[1] === field.path[1])).length, 0);
eq('the page lists the four modes plus the feature card', GROUPS.map(group => group.id), ['global', 'minimal', 'standard', 'ptc', 'cordis', 'other']);
eq('the feature card keeps only the surfaced switch', GROUPS.at(-1).fields.map(field => flat(field.path)), ['panel.enabled']);
eq('the global card reuses the exposed field list', GROUPS[0].fields.map(field => flat(field.path)), GLOBAL.map(field => flat(field.path)));
eq('executor sections drop the retired mode', [...EXECUTOR_SECTIONS], ['minimal', 'standard', 'ptc', 'cordis']);
eq('an unsaved row reads as the fork fallback', readExecutor({}), { engine: EXECUTOR_FALLBACK, path: '' });
eq('the fallback itself is the git rung', EXECUTOR_FALLBACK, 'git');
eq('the offered rungs exclude niubash', [...EXECUTOR_OFFERED], ['git']);
const pinned = 'C:/Program Files/Git/bin/bash.exe';
eq('an explicit path reads back', readExecutor({ standard: { bashPath: pinned } }), { engine: 'git', path: pinned });
eq('disagreeing modes read as mixed', readExecutor({ standard: { bashPath: pinned }, ptc: { bashPath: 'C:/other/bash.exe' } }), { engine: 'mixed', path: '' });
eq('a legacy niubash pin still reads as niubash', readExecutor({ standard: { bashPath: 'C:/payload/niu.exe' } }), { engine: 'niubash', path: '' });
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
const flag = /const NIUBASH_OFFERED = (true|false);/.exec(bundleText);
ok('the bundle carries the offered-rung flag', flag !== null);
ok('the bundle flag agrees with the profile', flag !== null && (flag[1] === 'true') === EXECUTOR_OFFERED.includes('niubash'));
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