// L25/L32: the companion lookup hardcoded the upstream package name (so the realpath check that
// identifies the mounting profile could never match) and memoised its answer under the clock alone
// (so a second caller with another environment read the first caller's tree for a minute).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { companionVersion } from '../../lib/settings/companion.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => {
    if (condition) { passed += 1; console.log('ok   ' + name); }
    else { failures.push(name); console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail)); }
};
const source = readFileSync(new URL('../../lib/settings/companion.js', import.meta.url), 'utf8');
const companionName = /const NAME = '([^']+)';/u.exec(source)?.[1];

const homeOf = (version) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-'));
    const modules = path.join(home, 'profiles', 'p1', 'node_modules', companionName);
    fs.mkdirSync(modules, { recursive: true });
    fs.writeFileSync(path.join(modules, 'package.json'), JSON.stringify({ name: companionName, version }));
    return home;
};
const envOf = (home) => ({ DSH_HOME: home, DSH_PROFILE: 'p1' });

const first = homeOf('1.0.0');
const second = homeOf('2.0.0');
ok('L32 the lookup reads the tree it is handed',
    companionVersion({ env: envOf(first), sweep: false }) === '1.0.0',
    String(companionVersion({ env: envOf(first), sweep: false })));
// The old cache was one slot for the whole process; this second environment would have been
// answered with the first one (or with undefined) for the next minute.
ok('L32 a different environment is not answered from the previous caller cache',
    companionVersion({ env: envOf(second), sweep: false }) === '2.0.0',
    String(companionVersion({ env: envOf(second), sweep: false })));
ok('L32 an absent tree still answers undefined instead of a stale version',
    companionVersion({ env: envOf(fs.mkdtempSync(path.join(os.tmpdir(), 'companion-empty-'))), sweep: false }) === undefined);
ok('L25 the self name comes from the profile identity, not a literal',
    /const SELF = IDENTITY\.packageName;/u.test(source) && !/const SELF = 'dsh-ops';/u.test(source));
fs.rmSync(first, { recursive: true, force: true });
fs.rmSync(second, { recursive: true, force: true });
console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exitCode = 1;
