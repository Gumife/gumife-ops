/**
 * Keeps the shipped component shape uniform.
 *
 * Every id in COMPONENTS must be a real directory with the five files the other
 * components carry (index.js, index.d.ts, package.json, icon.png, locale/en.json,
 * locale/zh.json), reachable through the package `exports` map, and typed in
 * defaults.d.ts. The delivery gate was shipped as a bare index.js for a while:
 * nothing imported it through the export map, so nothing broke, which is exactly
 * why the drift went unnoticed.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { COMPONENTS, componentEntry } from '../../lib/components/defaults.js';
const root = fileURLToPath(new URL('../../', import.meta.url));
const componentsDir = path.join(root, 'lib', 'components');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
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
const manifestName = (component) => {
    const file = path.join(componentsDir, component, 'package.json');
    if (!existsSync(file))
        return undefined;
    return JSON.parse(readFileSync(file, 'utf8')).name;
};
const declaredName = (file) => {
    const source = readFileSync(file, 'utf8');
    const own = /export const name = ['"]([^'"]+)['"]/.exec(source);
    if (own !== null)
        return own[1];
    // A component may re-export the name from the module that owns it.
    const forwarded = /export \{[^}]*\bname\b[^}]*\} from ['"]([^'"]+)['"]/.exec(source);
    if (forwarded === null)
        return undefined;
    const target = path.resolve(path.dirname(file), forwarded[1]);
    return existsSync(target) ? declaredName(target) : undefined;
};
const exportedName = (component) => {
    const file = path.join(componentsDir, component, 'index.js');
    return existsSync(file) ? declaredName(file) : undefined;
};
const REQUIRED = ['index.js', 'index.d.ts', 'package.json', 'icon.png', path.join('locale', 'en.json'), path.join('locale', 'zh.json')];
for (const component of COMPONENTS) {
    const dir = path.join(componentsDir, component);
    const missing = REQUIRED.filter((file) => !existsSync(path.join(dir, file)));
    ok(`${component}: carries the full component shape`, missing.length === 0, missing.join(', '));
    ok(`${component}: package.json name matches the module name`, manifestName(component) !== undefined && manifestName(component) === exportedName(component), `${manifestName(component)} vs ${exportedName(component)}`);
    for (const [key, target] of [
        [`./${component}`, `./lib/components/${component}/index.js`],
        [`./${component}/package.json`, `./lib/components/${component}/package.json`],
        [`./${component}/locale/*.json`, `./lib/components/${component}/locale/*.json`],
        [`./${component}/icon`, `./lib/components/${component}/icon.png`],
    ]) {
        const entry = pkg.exports?.[key];
        const actual = typeof entry === 'string' ? entry : entry?.default;
        ok(`${component}: exports "${key}"`, actual === target, String(actual));
    }
    const meta = JSON.parse(readFileSync(path.join(dir, 'locale', 'zh.json'), 'utf8')).meta;
    ok(`${component}: zh locale names and describes the row`, typeof meta?.title === 'string' && meta.title.length > 0 && typeof meta.description === 'string' && meta.description.length > 0, JSON.stringify(meta));
}
// A component id is only useful if the host can resolve it from the package name
// this fork actually publishes under.
const resolve = createRequire(import.meta.url).resolve;
for (const component of COMPONENTS) {
    const specifier = componentEntry(component);
    let resolved;
    try {
        resolved = resolve(specifier);
    }
    catch (error) {
        resolved = 'ERR: ' + error.code;
    }
    const expected = path.join(componentsDir, component, 'index.js');
    ok(`${component}: componentEntry resolves`, resolved === expected, `${specifier} -> ${resolved}`);
}
const dts = readFileSync(path.join(componentsDir, 'defaults.d.ts'), 'utf8');
const declared = /readonly \[([^\]]+)\]/.exec(dts);
ok('defaults.d.ts declares a component tuple', declared !== null);
if (declared !== null) {
    const ids = declared[1].split(',').map((part) => part.trim().replace(/^"|"$/g, ''));
    ok('defaults.d.ts matches COMPONENTS in order', JSON.stringify(ids) === JSON.stringify([...COMPONENTS]), ids.join(','));
}
console.log(`component-manifest: passed=${passed} failed=${failed}`);
process.exit(failed === 0 ? 0 : 1);
