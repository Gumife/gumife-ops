// L4: the provisioned store is a directory of version names, and the wrong comparator picks the
// older shell on a machine that installed the newer one. These assertions pin the order itself and
// the one place that reads it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareVersionNames, provisionedShell } from '../../lib/shells/paths.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => {
    if (condition) { passed += 1; console.log('ok   ' + name); }
    else { failures.push(name); console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail)); }
};
const newestFirst = (names) => [...names].sort(compareVersionNames).reverse();

// The bug as reported: character order puts 1.9.0 after 1.10.0.
ok('L4 1.10.0 is newer than 1.9.0', compareVersionNames('1.10.0', '1.9.0') > 0, String(compareVersionNames('1.10.0', '1.9.0')));
ok('L4 1.9.0 is older than 1.10.0', compareVersionNames('1.9.0', '1.10.0') < 0, String(compareVersionNames('1.9.0', '1.10.0')));
ok('L4 the sort a person expects', JSON.stringify(newestFirst(['1.9.0', '1.10.0', '1.10.1', '1.2.0'])) ===
    JSON.stringify(['1.10.1', '1.10.0', '1.9.0', '1.2.0']), JSON.stringify(newestFirst(['1.9.0', '1.10.0', '1.10.1', '1.2.0'])));
ok('L4 7.4.10 is newer than 7.4.9', compareVersionNames('7.4.10', '7.4.9') > 0, String(compareVersionNames('7.4.10', '7.4.9')));
ok('L4 a missing segment counts as zero', compareVersionNames('1.0', '1.0.0') === 0, String(compareVersionNames('1.0', '1.0.0')));
ok('L4 a release outranks its pre-release', compareVersionNames('7.4.6', '7.4.6-rc.1') > 0, String(compareVersionNames('7.4.6', '7.4.6-rc.1')));
ok('L4 pre-release numbers compare as numbers', compareVersionNames('7.4.6-rc.10', '7.4.6-rc.2') > 0,
    String(compareVersionNames('7.4.6-rc.10', '7.4.6-rc.2')));
ok('L4 a shorter pre-release sorts first', compareVersionNames('7.4.6-rc.1', '7.4.6-rc') > 0, String(compareVersionNames('7.4.6-rc.1', '7.4.6-rc')));
ok('L4 the comparator is antisymmetric on odd names', compareVersionNames('nightly', '1.0.0') === -compareVersionNames('1.0.0', 'nightly'),
    compareVersionNames('nightly', '1.0.0') + ' / ' + compareVersionNames('1.0.0', 'nightly'));
ok('L4 equal names compare equal', compareVersionNames('1.10.0', '1.10.0') === 0);

// The store, end to end: what provisionedShell actually returns.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-shell-order-'));
const store = path.join(home, 'dsh-ops', 'shells', 'pwsh');
const install = (version, withExe) => {
    const dir = path.join(store, version, 'bin');
    fs.mkdirSync(dir, { recursive: true });
    if (withExe) fs.writeFileSync(path.join(dir, 'pwsh.exe'), 'stub');
};
install('1.9.0', true);
install('1.10.0', true);
const env = { DSH_HOME: home };
const picked = provisionedShell({ kind: 'pwsh', env, platform: 'win32', arch: 'x64' });
ok('L4 the store hands back the newest installed version', picked?.version === '1.10.0', JSON.stringify(picked?.version));

// A leftover directory without the executable must not shadow a usable one.
install('1.11.0', false);
ok('L4 an empty version directory does not win', provisionedShell({ kind: 'pwsh', env, platform: 'win32', arch: 'x64' })?.version === '1.10.0',
    JSON.stringify(provisionedShell({ kind: 'pwsh', env, platform: 'win32', arch: 'x64' })?.version));

// An empty store is "not provisioned", not a crash.
ok('L4 an empty store answers undefined', provisionedShell({ kind: 'bash', env, platform: 'linux', arch: 'x64' }) === undefined);
fs.rmSync(home, { recursive: true, force: true });

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exitCode = 1;
