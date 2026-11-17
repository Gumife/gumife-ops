// Version and identity drift is a real incident here: the day the fork was renamed,
// the client bundle row id still said dsh-ops. One suite reads every declaration site.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { IDENTITY } from '../../lib/local/profile.js';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const root = path.resolve(here, '../..');
const read = (rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
const pkg = read('package.json');
const plugin = read('dsh-plugin.json');
const provenance = read('runtime/win32-x64/provenance.json');
let passed = 0;
const failures = [];
function check(name, fn) {
    try { fn(); passed += 1; console.log(`ok   ${name}`); }
    catch (err) { failures.push(name); console.log(`FAIL ${name}: ${err.message}`); }
}

check('package.json, dsh-plugin.json and the worker receipt agree on one version', () => {
    const versions = new Set([pkg.version, plugin.version, provenance.version]);
    if (versions.size !== 1) throw new Error([...versions].join(' vs '));
});
check('the version still reads as a fork of the upstream line', () => {
    if (!/^0\.\d+\.\d+-local\.\d+$/u.test(pkg.version)) throw new Error(pkg.version);
});
check('the bundle row id matches the package name', () => {
    if (IDENTITY.packageName !== pkg.name) throw new Error(`${IDENTITY.packageName} vs ${pkg.name}`);
});
check('the declared plugin name matches the package name', () => {
    if (IDENTITY.pluginName !== pkg.name) throw new Error(`${IDENTITY.pluginName} vs ${pkg.name}`);
});
check('dsh-plugin.json carries the same name', () => {
    if (plugin.name !== pkg.name) throw new Error(`${plugin.name} vs ${pkg.name}`);
});
check('the worker receipt pins a full sha256 and its upstream origin', () => {
    if (!/^[a-f0-9]{64}$/u.test(provenance.sha256)) throw new Error('sha256 is not a full digest');
    if (typeof provenance.upstream_version !== 'string') throw new Error('no upstream_version');
    if (typeof provenance.note !== 'string' || provenance.note.length === 0) throw new Error('no provenance note');
});
console.log(`=== ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exitCode = 1;
