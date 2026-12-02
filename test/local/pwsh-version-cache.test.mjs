// The pwsh version cache was a single slot keyed by time — exactly the shape L32 removed from the
// companion lookup: a second caller with another environment read the first one's answer for five
// minutes. hostPwshVersion now keys the cache by its inputs and accepts an injected probe, so the
// behaviour is testable without spawning a real shell.
import { readFileSync } from 'node:fs';
import { hostPwshVersion } from '../../lib/shells/pwsh-upgrade.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => {
    if (condition) { passed += 1; console.log('ok   ' + name); }
    else { failures.push(name); console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail)); }
};
const envOf = (localAppData) => ({ LOCALAPPDATA: localAppData });
const scripted = (value, calls) => (candidates) => { calls.push(candidates); return value; };

const first = [];
ok('a win32 host reports the probed version',
    hostPwshVersion({ platform: 'win32', env: envOf('C:/a'), now: () => 1000, probe: scripted('7.4.1', first) }) === '7.4.1');
ok('the probe sees the PATH candidate and the Store alias',
    first.length === 1 && first[0].length === 2 && first[0][0] === 'pwsh' && first[0][1].endsWith('pwsh.exe'),
    JSON.stringify(first));

const second = [];
const otherEnv = hostPwshVersion({ platform: 'win32', env: envOf('C:/b'), now: () => 2000, probe: scripted('5.1.0', second) });
ok('a different environment is not answered from the previous one', otherEnv === '5.1.0', String(otherEnv));
ok('...and it really probed instead of reading the cache', second.length === 1, String(second.length));

const third = [];
const cached = hostPwshVersion({ platform: 'win32', env: envOf('C:/a'), now: () => 3000, probe: scripted('9.9.9', third) });
ok('the same environment is answered from its own cache', cached === '7.4.1', String(cached));
ok('...without probing again', third.length === 0, String(third.length));

const fourth = [];
const expired = hostPwshVersion({ platform: 'win32', env: envOf('C:/a'), now: () => 1000 + 5 * 60_000 + 1, probe: scripted('7.5.0', fourth) });
ok('an expired entry is probed again', expired === '7.5.0' && fourth.length === 1, String(expired));

const fifth = [];
ok('a non-win32 host answers undefined',
    hostPwshVersion({ platform: 'linux', env: envOf('C:/a'), now: () => 1000, probe: scripted('1.0.0', fifth) }) === undefined);
ok('...without probing or caching', fifth.length === 0, String(fifth.length));

const sixth = [];
ok('an environment without LOCALAPPDATA asks only for pwsh',
    hostPwshVersion({ platform: 'win32', env: {}, now: () => 4000, probe: scripted('7.4.2', sixth) }) === '7.4.2'
    && sixth.length === 1 && sixth[0].length === 1, JSON.stringify(sixth));

const seventh = [];
hostPwshVersion({ platform: 'win32', env: envOf('C:/c'), now: () => 5000, probe: scripted(undefined, seventh) });
hostPwshVersion({ platform: 'win32', env: envOf('C:/c'), now: () => 5001, probe: scripted(undefined, seventh) });
ok('an absent pwsh is remembered instead of probed on every refresh', seventh.length === 1, String(seventh.length));

const source = readFileSync(new URL('../../lib/shells/pwsh-upgrade.js', import.meta.url), 'utf8');
ok('the module no longer keeps a single-slot cache', !/let cachedPwshVersion;/u.test(source));
ok('the cache is keyed by the environment', /const cachedPwshVersions = new Map\(\);/u.test(source));
ok('the probe is injectable', /options\.probe \?\? probePwshVersion/u.test(source));

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exitCode = 1;