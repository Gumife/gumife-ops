/**
 * #1056: the manifest range must admit the host line it is developed against.
 *
 * The host compares with includePrerelease: true
 * (D:\Ruanjian\DeepSeek Harness\resources\app\dsh\node_modules\@deepseek-ai\dsh-app-boot\lib\index.js:1099-1100
 * -> semver.satisfies(runtimeVersion, range, { includePrerelease: true })), so a
 * `<0.2.3-0` upper bound rejects every 0.2.3 prerelease even though the running
 * host may be one. Verified against semver with the host's own options:
 *   range '>=0.2.2-rc.1 <0.2.3-0' -> 0.2.3-alpha.2 false
 *   range '>=0.2.2-rc.1 <0.3.0-0' -> 0.2.3-alpha.2 true, 0.3.0-alpha.1 false
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'));
const cases = [];
const check = (name, fn) => {
    try { fn(); cases.push(['PASS', name]); }
    catch (error) { cases.push(['FAIL', name + ' :: ' + error.message]); }
};

check('engines.dsh and the DSH peer carry one range', () => {
    assert.equal(manifest.engines.dsh, manifest.peerDependencies['@deepseek-ai/dsh'],
        'a split range would let one check pass while the other rejects');
});

check('the range admits the whole 0.2 line and stops before 0.3', () => {
    assert.equal(manifest.engines.dsh, '>=0.2.2-rc.1 <0.3.0-0',
        'the upper bound must sit above every 0.2.x prerelease but below 0.3.0-0');
    const [, upper] = manifest.engines.dsh.split('<').map(part => part.trim());
    assert.equal(upper, '0.3.0-0', 'without includePrerelease parity the bound decides the next line');
});

check('the lower bound still keeps rc.1 as the floor', () => {
    assert.match(manifest.engines.dsh, /^>=0\.2\.2-rc\.1 /,
        'the floor is the first host line this fork was verified on');
});

check('node engines is untouched', () => {
    assert.equal(manifest.engines.node, '^22.19 || >=24');
});

for (const [status, name] of cases) console.log(status + ' ' + name);
const failed = cases.filter(([status]) => status === 'FAIL').length;
if (failed) { console.error(failed + '/' + cases.length + ' failed'); process.exit(1); }
console.log(cases.length + '/' + cases.length + ' passed');
