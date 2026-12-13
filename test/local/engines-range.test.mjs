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
 *
 * 2026-12-13: the desktop host moved to 0.3.0-rc.1 and this fork was verified on it
 * (ops_status ready, ops_bash, publication admissions), so the upper bound moved to
 * '<0.4.0-0'. Both declarations moved together: the host gate reads engines.dsh while
 * install-time tooling reads the peer range, and a split would let one accept a line
 * the other rejects.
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

check('the range admits the 0.2 and 0.3 lines and stops before 0.4', () => {
    assert.equal(manifest.engines.dsh, '>=0.2.2-rc.1 <0.4.0-0',
        '0.3.0-rc.1 is verified against this fork, so the bound sits above it and below 0.4.0-0');
    const [, upper] = manifest.engines.dsh.split('<').map(part => part.trim());
    assert.equal(upper, '0.4.0-0', 'without includePrerelease parity the bound decides the next line');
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
