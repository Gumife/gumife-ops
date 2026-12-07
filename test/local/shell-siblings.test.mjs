// Crashed install siblings in the shell store: a stage tree must not resolve, and must be swept (F411).
//
// provision-shells unpacks into "<version>.stage-<uuid>" and displaces the previous tree as
// "<version>.previous-<uuid>". A hard kill leaves either behind. Two things then went wrong: the
// resolver sorted directory names as versions, so "3.2.58.stage-…" outranked "3.2.57" and an
// unverified staging tree was handed out as the provisioned shell; and the version sweep skipped
// those names on purpose ("a name pattern alone is not ownership evidence"), so nothing ever
// reclaimed them.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isShellSiblingName, provisionedShell } from '../../lib/shells/paths.js';
import { provisionedShellStore } from '../../lib/shells/pins.js';
import { SHELL_RECEIPT_FILE, reclaimShellSiblings } from '../../lib/cli/provision-shells.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name) => readFileSync(path.join(root, 'lib', name), 'utf8');
const STAGE = '3.2.58.stage-11111111-2222-3333-4444-555555555555';
const PREVIOUS = '3.2.56.previous-66666666-7777-8888-9999-000000000000';

/** A home whose bash store holds the named version directories. */
function home(generations) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-shells-'));
    const store = provisionedShellStore({ env: { DSH_HOME: dir } });
    for (const { name, receipt = false } of generations) {
        const generation = path.join(store, 'bash', name);
        mkdirSync(path.join(generation, 'bin'), { recursive: true });
        writeFileSync(path.join(generation, 'bin', 'bash.exe'), 'x');
        if (receipt)
            writeFileSync(path.join(generation, SHELL_RECEIPT_FILE), '{}');
    }
    return { dir, store: path.join(store, 'bash') };
}

test('a stage or previous sibling is not a version name', () => {
    assert.equal(isShellSiblingName(STAGE), true);
    assert.equal(isShellSiblingName(PREVIOUS), true);
    assert.equal(isShellSiblingName('3.2.57'), false);
    assert.equal(isShellSiblingName('5.0.0-beta.1'), false);
});

test('an interrupted staging tree never resolves as the provisioned shell', () => {
    const { dir } = home([{ name: '3.2.57' }, { name: STAGE }]);
    try {
        const resolved = provisionedShell({ kind: 'bash', env: { DSH_HOME: dir }, platform: 'win32', arch: 'x64' });
        assert.equal(resolved?.version, '3.2.57');
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a displaced tree never resolves either, and the greatest plain version still wins', () => {
    const { dir } = home([{ name: '3.2.57' }, { name: PREVIOUS }, { name: '3.2.59' }]);
    try {
        const resolved = provisionedShell({ kind: 'bash', env: { DSH_HOME: dir }, platform: 'win32', arch: 'x64' });
        assert.equal(resolved?.version, '3.2.59');
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the sweep removes receipt-carrying siblings and keeps what it cannot claim', () => {
    const { dir, store } = home([
        { name: '3.2.59', receipt: true },
        { name: STAGE, receipt: true },
        { name: PREVIOUS, receipt: true },
        // A directory with the same name shape that this command did not build.
        { name: '3.2.55.stage-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' },
    ]);
    try {
        const lines = [];
        const result = reclaimShellSiblings(store, { log: (line) => { lines.push(line); }, warn: () => { } });
        assert.equal(result.removed.length, 2);
        assert.equal(result.kept.length, 1);
        assert.match(result.kept[0].detail, new RegExp(SHELL_RECEIPT_FILE, 'u'));
        // The version the store still names is never touched, receipt or not.
        assert.deepEqual(readdirSync(store).sort(), ['3.2.55.stage-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', '3.2.59'].sort());
        assert.equal(lines.filter((line) => line.includes('interrupted install')).length, 2, lines.join(' | '));
        assert.equal(lines.filter((line) => line.includes('kept:')).length, 1, lines.join(' | '));
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the sweep is a no-op on a store that does not exist', () => {
    assert.deepEqual(reclaimShellSiblings(path.join(os.tmpdir(), 'dsh-ops-no-store-xyz'), { log: () => { }, warn: () => { } }), { removed: [], kept: [] });
});

test('the install path sweeps siblings before it considers plain versions', () => {
    const source = read('cli/provision-shells.js');
    const install = source.slice(source.indexOf('export function provisionShell('), source.indexOf('export function reclaimShellSiblings'));
    assert.match(install, /const store = path\.join\(provisionedShellStore/u);
    assert.match(install, /reclaimShellSiblings\(store\);/u);
    assert.doesNotMatch(install, /includes\('\.stage-'\)/u, 'the ownership decision must live behind the helper');
    assert.equal(install.split('reclaimShellSiblings(').length - 1, 1);
});
