// F58: the host-source default was one hardcoded absolute path, so on a packaged install (where the
// host's presets live inside resources/app.asar) `npm run preset:check` printed "drift check
// skipped" and exited 0 forever. These assertions pin the discovery that replaced it and the exit
// codes that make a blind check loud.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
    PRESET_HOST_ROOT_ENV, PRESET_SOURCE, hostRoot, hostRootCandidates, hostRootInstruction,
    readHostPreset, readHostVersion,
} from '../../lib/presets/preset-sync.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const sourcePath = (root) => path.join(root, ...PRESET_SOURCE.split('/'));

const sandbox = () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-host-'));
    const withSource = path.join(tmp, 'with-source');
    const empty = path.join(tmp, 'empty');
    fs.mkdirSync(path.dirname(sourcePath(withSource)), { recursive: true });
    fs.writeFileSync(sourcePath(withSource), '# host preset\n- insert:\n');
    fs.mkdirSync(empty, { recursive: true });
    return { tmp, withSource, empty };
};

const run = (script, args, env) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, [PRESET_HOST_ROOT_ENV]: '', DSH_HOME: path.join(os.tmpdir(), 'no-dsh-home'), ...env },
});

test('F58 the host root is the first candidate that actually holds the source file', () => {
    const f = sandbox();
    assert.equal(hostRoot({ env: { [PRESET_HOST_ROOT_ENV]: f.withSource }, cwd: f.tmp, execPath: path.join(f.tmp, 'node.exe') }), f.withSource);
    assert.equal(hostRoot({ env: { [PRESET_HOST_ROOT_ENV]: f.empty }, cwd: f.tmp, execPath: path.join(f.tmp, 'node.exe') }), undefined,
        'a directory without the source is not a host root');
});

test('F58 discovery is the environment first, then two layouts under cwd and the executable', () => {
    const f = sandbox();
    const execPath = path.join(f.tmp, 'app', 'node.exe');
    const candidates = hostRootCandidates({ env: { [PRESET_HOST_ROOT_ENV]: f.empty }, cwd: f.tmp, execPath });
    assert.equal(candidates[0], path.resolve(f.empty));
    assert.ok(candidates.every(candidate => path.isAbsolute(candidate)));
    assert.equal(new Set(candidates).size, candidates.length, 'no duplicate candidates');
    assert.ok(candidates.includes(path.join(path.resolve(f.tmp), 'resources', 'app', 'dsh', 'node_modules')));
    assert.ok(candidates.some(candidate => candidate.includes(path.join('app', 'resources', 'app', 'dsh', 'node_modules'))),
        'the executable anchor is probed too');
});

test('F58 no hardcoded machine path survives in the module', () => {
    const source = fs.readFileSync(path.join(ROOT, 'lib/presets/preset-sync.js'), 'utf8');
    assert.doesNotMatch(source, /Ruanjian/u);
    assert.doesNotMatch(source, /PRESET_HOST_ROOT_DEFAULT/u);
    assert.match(source, /DSH_HOST_PACKAGES_DIR/u);
});

test('F58 an absent host source reads as null, not as an exception', async () => {
    assert.equal(await readHostPreset(undefined), null);
    assert.equal(await readHostVersion(undefined), null);
    assert.match(hostRootInstruction(), /resources\/app\.asar/u);
    assert.match(hostRootInstruction(), new RegExp(PRESET_HOST_ROOT_ENV, 'u'));
});

test('F58 preset:check reports a blind check with exit 2 instead of a silent pass', () => {
    const f = sandbox();
    const env = { [PRESET_HOST_ROOT_ENV]: f.empty };
    const blind = run('check-preset-drift.mjs', [], env);
    assert.equal(blind.status, 2, blind.stdout + blind.stderr);
    assert.match(blind.stderr, new RegExp(PRESET_HOST_ROOT_ENV, 'u'));
    assert.match(blind.stderr, /resources\/app\.asar/u);

    const allowed = run('check-preset-drift.mjs', ['--allow-missing'], env);
    assert.equal(allowed.status, 0, allowed.stdout + allowed.stderr);
    assert.match(allowed.stdout, /skipped \(--allow-missing\)/u);
});

test('F58 preset:check still fails on real drift and on a malformed --root', () => {
    const f = sandbox();
    const drifted = run('check-preset-drift.mjs', ['--root', f.withSource], {});
    assert.equal(drifted.status, 1, drifted.stdout + drifted.stderr);
    assert.match(drifted.stderr, /preset drift detected/u);

    const malformed = run('check-preset-drift.mjs', ['--root'], {});
    assert.equal(malformed.status, 2);
    assert.match(malformed.stderr, /--root needs the directory/u);
});

test('F58 preset:sync refuses to invent a source', () => {
    const f = sandbox();
    const sync = run('sync-preset-ops-ptc.mjs', [], { [PRESET_HOST_ROOT_ENV]: f.empty });
    assert.equal(sync.status, 2, sync.stdout + sync.stderr);
    assert.match(sync.stderr, /preset sync cannot run/u);
});
