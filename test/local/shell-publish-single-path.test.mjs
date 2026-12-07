// F207: `publishShellTools` was a 108-line global publisher with no caller and no test, and its
// admission checks had drifted from the live per-agent path. It is gone; these assertions keep it
// gone and pin the two admission rules it used to own onto the path that actually runs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as shells from '../../lib/shells.js';
import { mountSessionBash } from '../../lib/session-shells.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory())
        return walk(full);
    return /\.(?:js|mjs|ts)$/u.test(entry.name) ? [full] : [];
});

test('F207 the dead global publisher is gone and cannot come back unnoticed', () => {
    assert.equal(fs.existsSync(path.join(ROOT, 'lib/shells/publish.js')), false);
    assert.equal('publishShellTools' in shells, false, 'the barrel must not re-export it');
    const importers = [...walk(path.join(ROOT, 'lib')), ...walk(path.join(ROOT, 'bin'))]
        .filter(file => /shells\/publish(?:\.[jt]s)?['"`]/u.test(fs.readFileSync(file, 'utf8')))
        .map(file => path.relative(ROOT, file));
    assert.deepEqual(importers, [], 'nothing may import the removed module');
});

test('F207 the live path is the one mount wires up', () => {
    const mount = fs.readFileSync(path.join(ROOT, 'lib/consumer/mount.js'), 'utf8');
    assert.match(mount, /import \{ mountSessionBash \} from '\.\.\/session-shells\.js'/u);
    assert.match(fs.readFileSync(path.join(ROOT, 'lib/session-shells.js'), 'utf8'), /export function mountSessionBash/u);
});

test('F207 the publish switch stops publication before any registry work', () => {
    let touched = 0;
    const ctx = {
        logger: { warn: () => { touched += 1; } },
        get: () => { touched += 1; return undefined; },
    };
    const shellsResolved = { bash: { available: true, file: 'C:/x/bash.exe', source: 'bundled' }, pwsh: { available: false } };
    assert.equal(mountSessionBash(ctx, { publishBashTool: false }, shellsResolved), undefined);
    assert.equal(touched, 0, 'a disabled switch must not even ask for services');
});

test('F207 an unavailable rung publishes nothing and says why without throwing', () => {
    const warnings = [];
    const ctx = {
        logger: { warn: message => warnings.push(message) },
        get: () => { throw new Error('no service may be consulted for an unavailable rung'); },
    };
    assert.equal(mountSessionBash(ctx, { publishBashTool: true }, { bash: { available: false, detail: 'no bash on this box' }, pwsh: { available: false } }), undefined);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /bash unavailable: no bash on this box/u);
});
