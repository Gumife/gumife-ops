// Third pass: the "companion keeps the host shell visible" decision was written out three times
// (lib/index.js twice, lib/settings/runtime-actions.js once), and the snapshot's copy had dropped
// the caller's environment — an injected tree answered the mount while process.env answered the
// page. linkedPwsh is now the only place that answers it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { linkedPwsh } from '../../lib/settings/merged.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => {
    if (condition) { passed += 1; console.log('ok   ' + name); }
    else { failures.push(name); console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail)); }
};
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const companionName = /const NAME = '([^']+)';/u.exec(read('../../lib/settings/companion.js'))?.[1];
const homeOf = (version) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'linked-'));
    const dir = path.join(home, 'profiles', 'p1', 'node_modules', companionName);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: companionName, version }));
    return home;
};
const envOf = (home) => ({ DSH_HOME: home, DSH_PROFILE: 'p1' });

const installed = homeOf('1.0.0');
const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'linked-empty-'));

ok('a saved true keeps the host shell visible without asking the disk',
    linkedPwsh({ other: { raw: { pwsh7Link: true } } }, { env: envOf(empty) }) === true);
ok('a saved false hides it even when the companion is installed',
    linkedPwsh({ other: { raw: { pwsh7Link: false } } }, { env: envOf(installed) }) === false);
ok('no saved answer asks the installed tree',
    linkedPwsh({ other: { raw: {} } }, { env: envOf(installed) }) === true);
ok('an absent companion answers false',
    linkedPwsh({ other: { raw: {} } }, { env: envOf(empty) }) === false);
ok('a row without an other section still answers from the environment',
    linkedPwsh({}, { env: envOf(installed) }) === true);
ok('an undefined row answers instead of throwing',
    linkedPwsh(undefined, { env: envOf(empty) }) === false);

// The injected environment has to win over the process one: that is exactly what the snapshot's
// own copy had lost, so an injected tree could answer one caller and process.env the other.
const beforeHome = process.env.DSH_HOME;
const beforeProfile = process.env.DSH_PROFILE;
process.env.DSH_HOME = empty;
process.env.DSH_PROFILE = 'p1';
ok('an injected environment is not overruled by process.env',
    linkedPwsh({ other: { raw: {} } }, { env: envOf(installed) }) === true);
process.env.DSH_HOME = installed;
ok('the same call answers false when the injected tree is the empty one',
    linkedPwsh({ other: { raw: {} } }, { env: envOf(empty) }) === false);
if (beforeHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = beforeHome;
if (beforeProfile === undefined) delete process.env.DSH_PROFILE; else process.env.DSH_PROFILE = beforeProfile;

// One decision, three call sites, no copies left behind.
const indexSource = read('../../lib/index.js');
const actionsSource = read('../../lib/settings/runtime-actions.js');
const mergedSource = read('../../lib/settings/merged.js');
const copy = /companionVersion\(\{\s*sweep: false\s*\}\)/u;
ok('lib/index.js carries no hand-written copy of the decision', !copy.test(indexSource));
ok('runtime-actions.js carries no hand-written copy of the decision', !copy.test(actionsSource));
ok('lib/index.js asks linkedPwsh for the answer', /linkedPwsh\(config\)/u.test(indexSource));
ok('runtime-actions.js hands its own options to linkedPwsh', /linkedPwsh\(merged, this\.options\)/u.test(actionsSource));
ok('the snapshot still reports the installed version from its own options', /companionVersion\(this\.options\)/u.test(actionsSource));
ok('merged.js declares linkedPwsh exactly once', (mergedSource.match(/export function linkedPwsh\(/gu) ?? []).length === 1);
ok('merged.js is the module that imports the companion lookup', /from '\.\/companion\.js'/u.test(mergedSource));

fs.rmSync(installed, { recursive: true, force: true });
fs.rmSync(empty, { recursive: true, force: true });
console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exitCode = 1;