// A backup file must not ride along in the npm tarball (F69), and a checkout that cannot
// rebuild its payload must not do so in silence (F68).
//
// `files` is an include list, so `!**/*.bak-*` inside it does nothing: the 40 `*.bak-*`
// copies of lib/, docs/ and prompts/ files were packed into every tarball (793 KB, including
// a 92 KB lib/client.js.bak-* that looks exactly like the real bundle). The mechanism that does
// work is an `.npmignore` in each shipped directory, which npm applies even when `files` decides
// the set, and which is itself never packed. The first test below proves that against a real
// `npm pack --dry-run` in a fixture tree, so a change in npm's behaviour fails here rather than
// silently shipping backups again.
//
// bin/prepack.mjs used to exit 0 without a word whenever scripts/build.mjs was missing, which
// treated a trimmed checkout exactly like an unpacked package (#713 is about the latter). This
// fork's checkouts have no build script at all, so the honest fix is to keep packing and say so;
// the remaining tests pin three cases: checkout without a build, package without scripts/, and a
// checkout whose build runs or fails.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const prepack = path.join(root, 'bin', 'prepack.mjs');

const scratch = (label) => mkdtempSync(path.join(tmpdir(), 'dsh-ops-prepack-' + label + '-'));

// A checkout is recognisable by bin/prepack.mjs itself: it resolves its root one level up.
const checkout = (label) => {
    const dir = scratch(label);
    mkdirSync(path.join(dir, 'bin'), { recursive: true });
    copyFileSync(prepack, path.join(dir, 'bin', 'prepack.mjs'));
    return dir;
};
const run = (dir) => spawnSync(process.execPath, [path.join(dir, 'bin', 'prepack.mjs')], { encoding: 'utf8' });

test('npm applies a subdirectory .npmignore even when files decides the set', (t) => {
    const dir = scratch('pack');
    mkdirSync(path.join(dir, 'lib'), { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
        name: 'dsh-ops-packlist-fixture', version: '0.0.0', files: ['lib'],
    }, null, 2) + '\n');
    writeFileSync(path.join(dir, 'lib', 'a.js'), 'export const a = 1;\n');
    writeFileSync(path.join(dir, 'lib', 'a.js.bak-20260101-note'), 'old\n');
    writeFileSync(path.join(dir, 'lib', '.npmignore'), '*.bak-*\n');
    // `npm` is a .cmd shim on Windows, so the shell resolves it; the fixture path never enters the string.
    const result = spawnSync('npm pack --dry-run --json', { cwd: dir, encoding: 'utf8', shell: true });
    // npm is a separate program. A sandbox that refuses to spawn it says nothing about npm's
    // behaviour, so this case skips with that reason instead of reporting a defect in the plugin.
    const refusal = result.error?.code ?? (result.status !== 0 && /EPERM|EACCES/u.test(String(result.stderr)) ? 'EPERM' : null);
    if (refusal !== null) {
        t.skip('npm cannot run in this environment: ' + refusal);
        return;
    }
    assert.equal(result.status, 0, String(result.stderr));
    const packed = JSON.parse(result.stdout)[0].files.map((entry) => entry.path);
    assert.ok(packed.includes('lib/a.js'), 'the real file is packed');
    assert.ok(!packed.some((name) => name.includes('.bak-')), 'the backup is not packed: ' + packed.join(', '));
    assert.ok(!packed.includes('lib/.npmignore'), 'the ignore file itself is never packed');
});

test('every directory that holds a backup also carries the ignore rule', () => {
    const shipped = ['lib', 'docs', 'prompts'];
    const scanned = [];
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.includes('.bak-') && !scanned.includes(full)) scanned.push(full);
        }
    };
    for (const name of shipped) walk(path.join(root, name));
    // npm applies a directory's .npmignore to everything below it, so an ancestor rule counts.
    const covered = (file) => {
        for (let dir = path.dirname(file); dir.startsWith(root) && dir !== root; dir = path.dirname(dir)) {
            const ignore = path.join(dir, '.npmignore');
            try {
                if (readFileSync(ignore, 'utf8').split(/\r?\n/u).some((line) => line.trim() === '*.bak-*')) return true;
            }
            catch (error) {
                if (error.code !== 'ENOENT') throw error;
            }
        }
        return false;
    };
    // The rule is what ships, and npm applies an ancestor .npmignore to everything below it,
    // so the root of each shipped directory is where it has to exist. Demanding that this
    // checkout hold a backup made the test depend on whichever machine happened to make one:
    // a clean clone carries none, and the scan below then covered nothing.
    for (const name of shipped) {
        const ignore = path.join(root, name, '.npmignore');
        let listed = [];
        try {
            listed = readFileSync(ignore, 'utf8').split(/\r?\n/u);
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
        }
        assert.ok(listed.some((line) => line.trim() === '*.bak-*'), name + '/.npmignore must list *.bak-*; a backup made anywhere below is then covered');
    }
    for (const file of scanned)
        assert.ok(covered(file), path.relative(root, file) + ' would be packed: no .npmignore above it lists *.bak-*');
});

test('a checkout without a build script packs and says why', () => {
    const dir = checkout('nobuild');
    mkdirSync(path.join(dir, 'scripts'), { recursive: true });
    writeFileSync(path.join(dir, 'scripts', 'test-local.mjs'), '// repo-only\n');
    const result = run(dir);
    assert.equal(result.status, 0);
    assert.match(result.stderr, /no scripts\/build\.mjs, so nothing is rebuilt/);
    assert.match(result.stderr, /carries lib\/ exactly as it sits on disk/);
    assert.match(result.stderr, /verify:release/);
    assert.match(result.stderr, /check:client/);
    assert.equal(result.stdout, '');
});

test('an unpacked package stays silent, because it has no scripts/ at all', () => {
    const dir = checkout('package');
    const result = run(dir);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout, '');
});

test('a checkout whose build runs reports nothing extra, and a failing build stops the pack', () => {
    const dir = checkout('build');
    mkdirSync(path.join(dir, 'scripts', 'lib', 'build'), { recursive: true });
    writeFileSync(path.join(dir, 'scripts', 'lib', 'build', 'niubash.mjs'), '');
    writeFileSync(path.join(dir, 'scripts', 'build.mjs'),
        'import { writeFileSync } from \'node:fs\';\nwriteFileSync(new URL(\'../built.txt\', import.meta.url), \'yes\');\n');
    const ok = run(dir);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stderr, '');
    assert.equal(readFileSync(path.join(dir, 'built.txt'), 'utf8'), 'yes');
    writeFileSync(path.join(dir, 'scripts', 'build.mjs'), 'process.exit(3);\n');
    const failed = run(dir);
    assert.equal(failed.status, 3);
});
