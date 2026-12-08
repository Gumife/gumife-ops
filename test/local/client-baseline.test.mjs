// A pinned client difference must stay a difference (F70/F447 follow-up).
//
// bin/check-client.mjs compares the shipped bundle against its sources. The bundle used to be a
// frozen artifact with three deliberate differences, pinned in bin/client-baseline.json; since
// bin/build-client.mjs can rebake it, the shipped baseline is empty and the check is structural.
// The pinning machinery stays because a baseline must still fail on anything new or stale.
// A baseline is only useful while it is honest: it must pass when the pinned set is unchanged,
// fail on anything new, and fail when an entry stops matching (otherwise the file rots and the
// check quietly stops checking anything).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const checker = path.join(root, 'bin', 'check-client.mjs');

/** A bundle carrying one module whose imports map is the given JSON object text. */
const bundle = (imports, body) =>
    'window.__ModuleLoader__.load({id:"fixture",factory:(require)=>{return {'
    + JSON.stringify('client/a.js') + ':{imports:{' + imports + '},run(module,exports,require){' + body + '}}'
    + '}}})';

const PIN = [{ key: 'client/a.js', kind: 'unmapped-import', specifier: '../local/profile.js' }];

/** Build a throwaway root: one source module, one bundle, one baseline. */
const fixture = (sourceText, bundleText, baseline) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dsh-ops-client-baseline-'));
    mkdirSync(path.join(dir, 'lib', 'client'), { recursive: true });
    writeFileSync(path.join(dir, 'lib', 'client', 'a.js'), sourceText);
    writeFileSync(path.join(dir, 'lib', 'client.js'), bundleText);
    const baselineFile = path.join(dir, 'baseline.json');
    if (baseline !== undefined)
        writeFileSync(baselineFile, typeof baseline === 'string' ? baseline : JSON.stringify({ differences: baseline }));
    return { dir, baselineFile };
};

const run = (dir, baselineFile) =>
    spawnSync(process.execPath, [checker, '--root', dir, '--baseline', baselineFile], { encoding: 'utf8' });

const pinnedSource = 'import { value } from \'../local/profile.js\';\nexport const one = value;\n';
const pinnedBundle = bundle('', 'exports.one = 1;');

test('a pinned difference passes and is still printed', () => {
    const { dir, baselineFile } = fixture(pinnedSource, pinnedBundle, PIN);
    const done = run(dir, baselineFile);
    assert.equal(done.status, 0, done.stderr);
    assert.match(done.stdout, /matches its baseline: 1 known difference/);
    assert.match(done.stdout, /client\/a\.js: imports \.\.\/local\/profile\.js/);
});

test('a new difference fails even while the pinned one still matches', () => {
    const { dir, baselineFile } = fixture(
        pinnedSource + 'export const two = 2;\n',
        pinnedBundle,
        PIN,
    );
    const done = run(dir, baselineFile);
    assert.equal(done.status, 1, done.stdout);
    assert.match(done.stderr, /1 difference, plus 1 pinned in the baseline/);
    assert.match(done.stderr, /client\/a\.js: exports two, which the bundle does not define/);
    assert.doesNotMatch(done.stderr, /imports \.\.\/local\/profile\.js/);
});

test('a baseline entry that no longer matches anything fails the check', () => {
    const { dir, baselineFile } = fixture('export const one = 1;\n', bundle('', 'exports.one = 1;'), PIN);
    const done = run(dir, baselineFile);
    assert.equal(done.status, 1, done.stdout);
    assert.match(done.stderr, /names 1 difference that no longer occurs/);
    assert.match(done.stderr, /client\/a\.js unmapped-import \.\.\/local\/profile\.js/);
});

test('a malformed baseline is an error, not an empty baseline', () => {
    const { dir, baselineFile } = fixture(pinnedSource, pinnedBundle, '{ this is not json');
    const done = run(dir, baselineFile);
    assert.equal(done.status, 2, done.stdout);
    assert.match(done.stderr, /The client baseline is unreadable/);
});

test('a baseline missing its differences array is refused', () => {
    const { dir, baselineFile } = fixture(pinnedSource, pinnedBundle, JSON.stringify({ reason: 'no list' }));
    const done = run(dir, baselineFile);
    assert.equal(done.status, 2, done.stdout);
    assert.match(done.stderr, /expected an object with a "differences" array/);
});

test('the shipped baseline covers the real tree exactly, with nothing left over', () => {
    const done = spawnSync(process.execPath, [checker], { encoding: 'utf8' });
    assert.equal(done.status, 0, done.stderr);
    assert.match(done.stdout, /Client bundle matches its sources/);
});
