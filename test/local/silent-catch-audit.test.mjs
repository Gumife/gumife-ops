// The rule this pins: a catch block with neither a statement nor a note is a failure
// nobody decided to hide. This fork produced four such failures in one week (resident
// probe, prompt section, capability cache, frame timer), so the discipline is checked
// rather than trusted: new unannotated catches fail the check, and the two deliberate
// ones stay named in bin/silent-catch-allowlist.json with the reason each is silent.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compare, loadAllowlist, normalizeLine, scanSource, silentCatches } from '../../bin/check-silent-catches.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(root, 'bin', 'check-silent-catches.mjs');
const scratch = (label) => mkdtempSync(path.join(process.env.TEMP || tmpdir(), 'dsh-ops-catch-' + label + '-'));

const run = (args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

test('a catch with no statement and no note is flagged with its line and snippet', () => {
    const text = ['function a() {', '    try { work(); }', '    catch { }', '}', ''].join('\n');
    const hits = scanSource(text, 'lib/a.js');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].line, 3);
    assert.equal(hits[0].snippet, 'catch { }');
    assert.equal(hits[0].noted, false);
});

test('a note inside the block clears it, and so does a statement', () => {
    const noted = ['try { work(); }', 'catch (error) {', '    // measured, not enforced', '}'].join('\n');
    const stated = ['try { work(); }', 'catch (error) {', '    failures += 1;', '}'].join('\n');
    assert.equal(scanSource(noted, 'lib/b.js').filter(hit => !hit.noted).length, 0);
    assert.equal(scanSource(stated, 'lib/b.js').length, 0);
});

test('a promise catch with an empty arrow body is flagged too', () => {
    const text = 'void ready.catch(() => { });';
    const hits = scanSource(text, 'lib/c.js');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].snippet, 'void ready.catch(() => { });');
});

test('compare separates new from pinned and names pins that no longer occur', () => {
    const allowlist = [{ file: 'lib/a.js', snippet: normalizeLine('catch { }'), reason: 'deliberate' }];
    const hits = [{ file: 'lib/a.js', line: 3, snippet: 'catch { }', noted: false }, { file: 'lib/d.js', line: 9, snippet: 'catch { }', noted: false }];
    const result = compare(allowlist, hits);
    assert.deepEqual(result.unknown.map(hit => hit.file), ['lib/d.js']);
    assert.deepEqual(result.known.map(hit => hit.file), ['lib/a.js']);
    assert.equal(result.stale.length, 0);
    const removed = compare(allowlist, []);
    assert.equal(removed.stale.length, 1);
});

test('a new unannotated catch fails the check and names its location', () => {
    const dir = scratch('new');
    try {
        mkdirSync(path.join(dir, 'lib'), { recursive: true });
        writeFileSync(path.join(dir, 'lib', 'a.js'), ['try { go(); }', 'catch { }', ''].join('\n'));
        writeFileSync(path.join(dir, 'allow.json'), JSON.stringify({ entries: [] }));
        const result = run(['--root', dir, '--allowlist', path.join(dir, 'allow.json')]);
        assert.equal(result.status, 1);
        assert.match(result.stdout, /lib\/a\.js:2/u);
        assert.match(result.stdout, /1 new, 0 stale/u);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the same catch passes once a note is written, and fails again when the pin goes stale', () => {
    const dir = scratch('note');
    try {
        mkdirSync(path.join(dir, 'lib'), { recursive: true });
        writeFileSync(path.join(dir, 'lib', 'a.js'), ['try { go(); }', 'catch { /* host teardown already collected it */ }', ''].join('\n'));
        writeFileSync(path.join(dir, 'allow.json'), JSON.stringify({ entries: [
            { file: 'lib/a.js', snippet: 'catch { }', reason: 'still listed after the note arrived' },
        ] }));
        const result = run(['--root', dir, '--allowlist', path.join(dir, 'allow.json')]);
        assert.equal(result.status, 1);
        assert.match(result.stdout, /no longer occurs/u);
        writeFileSync(path.join(dir, 'allow.json'), JSON.stringify({ entries: [] }));
        assert.equal(run(['--root', dir, '--allowlist', path.join(dir, 'allow.json')]).status, 0);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a malformed allowlist and a missing value both exit 2', () => {
    const dir = scratch('bad');
    try {
        mkdirSync(path.join(dir, 'lib'), { recursive: true });
        writeFileSync(path.join(dir, 'lib', 'a.js'), 'catch { }\n');
        writeFileSync(path.join(dir, 'broken.json'), '{ not json');
        const malformed = run(['--root', dir, '--allowlist', path.join(dir, 'broken.json')]);
        assert.equal(malformed.status, 2);
        assert.match(malformed.stderr, /unusable/u);
        writeFileSync(path.join(dir, 'shape.json'), JSON.stringify({ entries: [{ file: 'lib/a.js' }] }));
        assert.equal(run(['--root', dir, '--allowlist', path.join(dir, 'shape.json')]).status, 2);
        assert.equal(run(['--root']).status, 2);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('this checkout carries a note on every silent catch and pins none', () => {
    const hits = silentCatches(root).filter(hit => !hit.noted);
    assert.deepEqual(hits, []);
    const allowlist = loadAllowlist(path.join(root, 'bin', 'silent-catch-allowlist.json'));
    assert.deepEqual(allowlist, []);
    const result = run([]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /0 unannotated, all pinned \(0\)/u);
});
