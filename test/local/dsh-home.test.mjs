import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { dshHome, indexCachePath } from '../../lib/paths.js';

const root = path.resolve(import.meta.dirname, '../..');
const fallback = path.join(homedir(), '.dsh');

test('dshHome falls back to the OS home when DSH_HOME is absent', () => {
    assert.equal(dshHome({}), fallback);
});

test('an empty or whitespace DSH_HOME falls back instead of going relative', () => {
    // `??` would keep the empty string and the resulting relative path would resolve against the
    // caller's cwd: ACL backups, bash runtimes and profile lookups would all land nowhere useful.
    assert.equal(dshHome({ DSH_HOME: '' }), fallback, 'an empty DSH_HOME falls back');
    assert.equal(dshHome({ DSH_HOME: '   ' }), fallback, 'a whitespace-only DSH_HOME falls back too');
});

test('a configured DSH_HOME is resolved to an absolute path', () => {
    const configured = dshHome({ DSH_HOME: path.join('D:', 'ops-home') });
    assert.ok(path.isAbsolute(configured), 'a configured home is absolute');
    assert.equal(configured, path.resolve(path.join('D:', 'ops-home')));
    const relative = dshHome({ DSH_HOME: path.join('rel', 'dir') });
    assert.ok(path.isAbsolute(relative), 'a relative DSH_HOME is resolved against the cwd, never kept relative');
});

test('indexCachePath defaults under the configured home', () => {
    const home = dshHome({ DSH_HOME: path.join('D:', 'ops-home') });
    assert.equal(indexCachePath(home), path.join(home, 'dsh-ops', 'index-cache'));
    assert.ok(path.isAbsolute(indexCachePath()), 'the default cache path is absolute');
});

function sources() {
    const found = [];
    const walk = dir => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) { walk(full); continue; }
            if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) found.push(full);
        }
    };
    walk(path.join(root, 'lib'));
    return found;
}

test('no runtime module keeps an empty DSH_HOME by using ??', () => {
    // The one home resolver is dshHome(); reaching for the variable directly reintroduces the relative
    // path this suite pins. Four modules were fixed at once by this rule, so it is asserted repo-wide.
    const offenders = sources().filter(file => /process\.env\.DSH_HOME\s*\?\?/.test(readFileSync(file, 'utf8')));
    assert.deepEqual(offenders.map(f => path.relative(root, f)), [], 'these files bypass dshHome()');
});

test('the DSH_HOME scan actually sees the runtime sources', () => {
    // A scan that walks nothing would pass the rule above for the wrong reason.
    const files = sources();
    assert.ok(files.length > 200, `expected the lib tree, found ${files.length} files`);
    assert.ok(files.some(f => f.endsWith(path.join('lib', 'paths.js'))), 'paths.js is inside the scanned tree');
});
