// The shipped client bundle must not be older than the sources it was baked from (F70/F447).
//
// lib/client.js is the only client artifact a host loads; lib/client/*.js exist for readability.
// The sources are themselves transpiled JSX and this checkout has no bundler and an empty
// node_modules, so the two cannot be compared byte for byte. What bin/check-client.mjs compares
// instead is the structural contract: which modules are carried, what each module's import map
// says, and which names each module exports. The page silently runs an older build when any of
// those disagree — the ops-ptc group switch is missing from the real bundle for exactly that
// reason — so the disagreement has to be visible before a release rather than at the page.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyseBundle, compare, sourceExports, sourceImports } from '../../bin/check-client.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const checker = path.join(root, 'bin', 'check-client.mjs');

// A bake writes "key":{imports:{spec:key},run(module,exports,require){…}}; these helpers build
// the same shape small enough to reason about.
const moduleText = (key, imports, body) =>
    JSON.stringify(key) + ':{imports:{' + imports + '},run(module,exports,require){' + body + '}}';
const bundleText = (...modules) =>
    'window.__ModuleLoader__.load({id:"fixture",factory:(require)=>{return {' + modules.join(',') + '}}})';
const source = (text) => text;
const sources = (entries) => new Map(entries);

test('a bundle that matches its sources has nothing to report', () => {
    const text = bundleText(
        moduleText('client/b.js', '', 'exports.two = 2;'),
        moduleText('client/a.js', '"./b.js":"client/b.js"', 'const b = require("./b.js"); exports.one = 1;'),
    );
    const map = sources([
        ['client/b.js', source('export const two = 2;')],
        ['client/a.js', source('import { two } from \'./b.js\';\nexport const one = two;')],
    ]);
    assert.deepEqual(compare({ bundleText: text, sources: map }), []);
    assert.equal(analyseBundle(text).get('client/a.js').imports.get('./b.js'), 'client/b.js');
});

test('a source module the bundle never carries is reported', () => {
    const text = bundleText(moduleText('client/a.js', '', 'exports.one = 1;'));
    const problems = compare({ bundleText: text, sources: sources([
        ['client/a.js', source('export const one = 1;')],
        ['client/extra.js', source('export const extra = 1;')],
    ]) });
    assert.deepEqual(problems, ['client/extra.js: the source exists but the bundle never carries it']);
});

test('a source import the bundle does not map names both readings', () => {
    const text = bundleText(moduleText('client/a.js', '', 'exports.one = 1;'));
    const problems = compare({ bundleText: text, sources: sources([
        ['client/a.js', source('import { value } from \'../local/profile.js\';\nexport const one = value;')],
    ]) });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /client\/a\.js: imports \.\.\/local\/profile\.js/);
    assert.match(problems[0], /either the bake inlined it/);
    assert.match(problems[0], /local\/profile\.js is not bundled at all/);
});

test('an import the bundle maps to the wrong module is reported', () => {
    const text = bundleText(
        moduleText('client/b.js', '', 'exports.two = 2;'),
        moduleText('client/c.js', '', 'exports.three = 3;'),
        moduleText('client/a.js', '"./b.js":"client/c.js"', 'exports.one = 1;'),
    );
    const problems = compare({ bundleText: text, sources: sources([
        ['client/a.js', source('import { two } from \'./b.js\';\nexport const one = two;')],
        ['client/b.js', source('export const two = 2;')],
        ['client/c.js', source('export const three = 3;')],
    ]) });
    assert.deepEqual(problems, ['client/a.js: maps ./b.js to client/c.js instead of client/b.js']);
});

test('an export the bundle does not define is reported', () => {
    const text = bundleText(moduleText('client/a.js', '', 'exports.one = 1;'));
    const problems = compare({ bundleText: text, sources: sources([
        ['client/a.js', source('export const one = 1;\nexport function two() {}')],
    ]) });
    assert.deepEqual(problems, ['client/a.js: exports two, which the bundle does not define']);
});

test('a dangling map entry and a star re-export are reported, not guessed at', () => {
    const text = bundleText(
        moduleText('client/b.js', '', 'exports.two = 2;'),
        moduleText('client/a.js', '"./b.js":"client/b.js"', 'exports.one = 1;'),
    );
    const problems = compare({ bundleText: text, sources: sources([
        ['client/b.js', source('export const two = 2;')],
        ['client/a.js', source('export * from \'./b.js\';\nexport const one = 1;')],
    ]) });
    assert.deepEqual(problems, ['client/a.js: export * from is not checked here; inline the names']);
});

test('the bundle maps an import the source never makes', () => {
    const text = bundleText(
        moduleText('client/b.js', '', 'exports.two = 2;'),
        moduleText('client/a.js', '"./b.js":"client/b.js"', 'exports.one = 1;'),
    );
    const problems = compare({ bundleText: text, sources: sources([
        ['client/a.js', source('export const one = 1;')],
        ['client/b.js', source('export const two = 2;')],
    ]) });
    assert.deepEqual(problems, ['client/a.js: the bundle maps ./b.js but the source never imports it']);
});

test('a file that carries no module map is reported rather than read as empty', () => {
    const problems = compare({ bundleText: 'module.exports = {}', sources: sources([['client/a.js', source('export const one = 1;')]]) });
    assert.deepEqual(problems, [
        'lib/client.js carries no module map; it is not a baked bundle',
        'client/a.js: the source exists but the bundle never carries it',
    ]);
});

// Pinned to today's truth: the only structural difference is that three source modules import
// ../local/profile.js while the bundle inlined those constants (and froze them). The module set
// and every exported name already agree. When the bundle is rebaked this list becomes empty and
// this expectation is updated in the same commit.
test('the real tree differs only where the bake inlined local/profile.js', () => {
    const clientDir = path.join(root, 'lib', 'client');
    const files = readdirSync(clientDir).filter((name) => name.endsWith('.js'))
        .map((name) => [path.posix.join('client', name), path.join(clientDir, name)]);
    files.push(['settings/runtime-contract.js', path.join(root, 'lib', 'settings', 'runtime-contract.js')]);
    const map = sources(files.map(([key, file]) => [key, readFileSync(file, 'utf8')]));
    const text = readFileSync(path.join(root, 'lib', 'client.js'), 'utf8');
    const modules = analyseBundle(text);
    assert.equal(modules.size, map.size);
    for (const [key, module] of modules) assert.ok(module.exports.size > 0, key + ' parsed no exports');
    const problems = compare({ bundleText: text, sources: map });
    assert.deepEqual(problems.map((problem) => problem.slice(0, problem.indexOf(': '))).sort(),
        ['client/row-form.js', 'client/row-schema.js', 'settings/runtime-contract.js']);
    for (const problem of problems)
        assert.match(problem, /imports \.\.\/local\/profile\.js, which the bundle does not map/);
});

test('the command exits 0 on a consistent root and 1 with the reasons on a stale one', () => {
    const fixture = mkdtempSync(path.join(tmpdir(), 'dsh-ops-client-'));
    mkdirSync(path.join(fixture, 'lib', 'client'), { recursive: true });
    mkdirSync(path.join(fixture, 'lib', 'settings'), { recursive: true });
    writeFileSync(path.join(fixture, 'lib', 'client', 'a.js'), 'export const one = 1;\n');
    writeFileSync(path.join(fixture, 'lib', 'settings', 'runtime-contract.js'), 'export const seven = 7;\n');
    writeFileSync(path.join(fixture, 'lib', 'client.js'), bundleText(
        moduleText('client/a.js', '', 'exports.one = 1;'),
        moduleText('settings/runtime-contract.js', '', 'exports.seven = 7;'),
    ));
    const run = () => spawnSync(process.execPath, [checker, '--root', fixture], { encoding: 'utf8' });
    const clean = run();
    assert.equal(clean.status, 0, clean.stderr);
    assert.match(clean.stdout, /matches its sources: 2 modules/);
    writeFileSync(path.join(fixture, 'lib', 'client', 'a.js'), 'export const one = 1;\nexport const two = 2;\n');
    const stale = run();
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /older than its sources \(1 difference\)/);
    assert.match(stale.stderr, /client\/a\.js: exports two, which the bundle does not define/);
});
