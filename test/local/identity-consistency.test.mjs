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
check('the worker receipt pins a full sha256 and, when prebuilt, its upstream origin', () => {
    if (!/^[a-f0-9]{64}$/u.test(provenance.sha256)) throw new Error('sha256 is not a full digest');
    // Two shapes are legitimate and the receipt has to accommodate both. A payload taken from the
    // upstream release names it; a payload built from this tree has no upstream binary behind it,
    // so demanding that field made the check describe one machine rather than the package.
    if (provenance.upstream_version !== undefined) {
        if (!/^0\.\d+\.\d+$/u.test(provenance.upstream_version))
            throw new Error('upstream_version is not a release: ' + provenance.upstream_version);
        if (typeof provenance.note !== 'string' || provenance.note.length === 0)
            throw new Error('a prebuilt payload must carry its provenance note');
    }
});
// M11: the shipped bundle is a hand-patched artifact, so the client sources can drift from it
// unnoticed. Both name this package: PACKAGE gates the status card, and the fallback service key
// is the package name. (`remote.opsSettings` is the documented primary key and is not a package
// name, so only the fallback is checked.)
check('the client sources and the shipped bundle name this package, not the upstream one', () => {
    // lib/client/index.js registers under the row id, not a PACKAGE constant, so PACKAGE is required
    // only where it is declared; every file must still name this package in its fallback key.
    const inspect = (rel, needsPackage) => {
        const text = readFileSync(path.join(root, rel), 'utf8');
        const name = /const PACKAGE = '([^']+)'/u.exec(text)?.[1];
        if (needsPackage && name !== pkg.name) throw new Error(rel + ' PACKAGE ' + name);
        if (!needsPackage && /const PACKAGE = '([^']+)'/u.test(text)) throw new Error(rel + ' unexpectedly declares PACKAGE');
        for (const match of text.matchAll(/ctx\.get\('remote\.(dsh-ops[^']*)'\)/gu))
            if (match[1] !== pkg.name) throw new Error(rel + ' fallback service key remote.' + match[1]);
    };
    inspect('lib/client.js', true);
    inspect('lib/client/detail.js', true);
    inspect('lib/client/index.js', false);
});
console.log(`=== ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exitCode = 1;
