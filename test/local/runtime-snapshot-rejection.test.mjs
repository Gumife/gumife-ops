// L18: a rejected row must not be answered with the defaults.
//
// modeViews() used to fall back to resolveMergedConfig({}) inside its catch, so a row the Host
// refused produced a page describing the default executor rather than saying the row was
// rejected. These cases drive the real RuntimeActions.snapshot().

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { RuntimeActions } = await import('../../lib/settings/runtime-actions.js');
const { readMergedConfig } = await import('../../lib/settings/merged.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

const host = (config) => new RuntimeActions({ config, platform: 'win32', arch: 'x64',
    env: { DSH_HOME: join(root, '.nowhere') } });

console.log('a rejected row is reported as rejected');
{
    const snapshot = host(() => ({ nope: 1 })).snapshot();
    check('the snapshot carries the reason', typeof snapshot.configError === 'string'
        && snapshot.configError.includes('unknown section \"nope\"'), snapshot.configError);
    check('every mode refuses to claim an executor', snapshot.modes.every(mode => mode.available === false && mode.source === 'missing'));
    check('every mode names the rejection', snapshot.modes.every(mode => mode.detail.startsWith('Configuration rejected: ')));
    check('no mode is reported as enabled', snapshot.modes.every(mode => mode.enabled === false));
    check('and no shared executor is invented', snapshot.bash === undefined);
}

console.log('a config getter that throws is the same situation');
{
    const snapshot = host(() => { throw new Error('row is unreadable'); }).snapshot();
    check('the thrown message is kept', snapshot.configError === 'row is unreadable', snapshot.configError);
    check('and the modes still say rejected', snapshot.modes.every(mode => mode.detail === 'Configuration rejected: row is unreadable'));
}

console.log('a row that resolves is untouched');
{
    const snapshot = host(() => ({})).snapshot();
    check('no rejection is reported', snapshot.configError === undefined);
    check('every built-in mode is present', snapshot.modes.length === 4);
    check('modes report booleans, not the rejection text', snapshot.modes.every(mode => typeof mode.available === 'boolean'
        && !mode.detail.startsWith('Configuration rejected: ')));
}

console.log('readMergedConfig keeps the two outcomes apart');
{
    const ok = readMergedConfig(() => ({ panel: { enabled: true } }));
    check('a resolvable row returns merged sections', ok.merged !== undefined && ok.configError === undefined
        && ok.merged.panel.enabled === true);
    const rejected = readMergedConfig(() => ({ 'no-such-section': {} }));
    check('a rejected row returns only the message', rejected.merged === undefined
        && rejected.configError.includes('unknown section'));
    const absent = readMergedConfig(undefined);
    check('a fiber without a config getter still resolves the defaults', absent.merged !== undefined);
}

console.log('runtime-actions no longer substitutes defaults');
{
    const text = readFileSync(join(root, 'lib/settings/runtime-actions.js'), 'utf8');
    check('no resolveMergedConfig({}) fallback remains', !/resolveMergedConfig\(\s*\{\s*\}\s*\)/u.test(text));
    check('the snapshot publishes the reason when there is one',
        /configError === undefined \? \{\} : \{ configError \}/u.test(text));
}

console.log('and the page shows the rejection instead of the help text');
{
    const expression = (file) => {
        const text = readFileSync(join(root, file), 'utf8');
        return text.match(/const note = (snapshot\?\.configError \?\? t\('runtimeHelp'\));/u)?.[1];
    };
    for (const file of ['lib/client/detail.js', 'lib/client.js']) {
        const found = expression(file);
        check(`${file} derives the note from the snapshot`, typeof found === 'string');
        if (typeof found !== 'string')
            continue;
        const evaluate = new Function('snapshot', 't', `return (${found});`);
        const t = (key) => `<${key}>`;
        check(`${file}: no snapshot keeps the help text`, evaluate(undefined, t) === '<runtimeHelp>');
        check(`${file}: a resolved snapshot keeps the help text`, evaluate({}, t) === '<runtimeHelp>');
        check(`${file}: a rejected snapshot shows the reason`, evaluate({ configError: 'boot failed' }, t) === 'boot failed');
    }
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
