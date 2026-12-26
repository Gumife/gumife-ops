// A version that ships without a changelog entry is a version nobody can read
// about later. This is the only place that would notice.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const changelog = readFileSync(path.join(root, 'docs/CHANGELOG.md'), 'utf8');

test('the package version has its own changelog section', () => {
    const heading = '## [' + pkg.version + ']';
    assert.ok(changelog.includes(heading), 'docs/CHANGELOG.md has no section ' + heading + '; add one before bumping the version');
});

test('the newest versioned section is the one that ships', () => {
    const versions = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+[^\]]*)\]/gmu)].map((hit) => hit[1]);
    assert.ok(versions.length > 0, 'no versioned sections at all');
    assert.equal(versions[0], pkg.version, 'the top versioned section is ' + versions[0] + ', the package is ' + pkg.version);
});

test('every version in package.json appears once, not twice', () => {
    const hits = changelog.split('## [' + pkg.version + ']').length - 1;
    assert.equal(hits, 1, 'the current version has ' + hits + ' sections');
});
