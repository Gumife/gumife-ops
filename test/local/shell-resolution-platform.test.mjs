// F344: the Windows branch never walked the system-shell ladder, so
// `allowSystemShellFallback` could not change any answer on any platform. These assertions pin the
// platform split that replaced it: Windows answers config-or-pinned-Niubash, POSIX answers with the
// host's own bash, and neither consults the legacy key.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveShells } from '../../lib/shells/resolve.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');

const sandbox = () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-resolution-'));
    const binDir = path.join(tmp, 'bin');
    const emptyRoot = path.join(tmp, 'empty');
    fs.mkdirSync(binDir, { recursive: true });
    fs.mkdirSync(emptyRoot, { recursive: true });
    // Both spellings: the POSIX rung asks for `bash`, the Windows one for `bash.exe`, and the
    // fixture is built by whichever host runs the suite.
    for (const name of ['bash', 'bash.exe']) fs.writeFileSync(path.join(binDir, name), '#!/bin/sh\n');
    return { tmp, binDir, emptyRoot, onPath: path.join(binDir, 'bash.exe'), missing: path.join(tmp, 'nope', 'bash.exe') };
};

const resolve = (config, { platform, env, bundleRoot }) => resolveShells(
    { publishBashTool: true, ...config },
    { bundleRoot, env, platform, arch: 'x64' },
);

test('F344 a Windows host with bash on PATH and the legacy key set still reports missing', () => {
    const f = sandbox();
    const env = { PATH: f.binDir, Path: f.binDir, ProgramFiles: path.join(f.tmp, 'pf') };
    for (const allowSystemShellFallback of [true, false]) {
        const bash = resolve({ allowSystemShellFallback }, { platform: 'win32', env, bundleRoot: f.emptyRoot }).bash;
        assert.equal(bash.available, false, 'ambient bash is never used');
        assert.equal(bash.source, 'missing', 'the Windows answer has no PATH rung');
        assert.match(bash.detail, /No automatic Git Bash or system shell fallback/u);
    }
});

test('F344 the legacy key changes no answer on either platform', () => {
    const f = sandbox();
    const env = { PATH: f.binDir, Path: f.binDir, ProgramFiles: path.join(f.tmp, 'pf') };
    for (const platform of ['win32', 'linux', 'darwin']) {
        for (const bashPath of [undefined, f.onPath, f.missing]) {
            const on = resolve({ bashPath, allowSystemShellFallback: true }, { platform, env, bundleRoot: f.emptyRoot }).bash;
            const off = resolve({ bashPath, allowSystemShellFallback: false }, { platform, env, bundleRoot: f.emptyRoot }).bash;
            assert.deepEqual(on, off, platform + ' bashPath=' + String(bashPath));
        }
    }
});

test('F344 a POSIX host runs its own bash from PATH', () => {
    const f = sandbox();
    const env = { PATH: f.binDir };
    const bash = resolve({}, { platform: 'linux', env, bundleRoot: f.emptyRoot }).bash;
    assert.equal(bash.available, true);
    assert.equal(bash.source, 'path');
    assert.equal(bash.file, path.join(f.binDir, 'bash'));
});

test('F344 a POSIX host with no bash anywhere reports missing, with the POSIX remedy', () => {
    const f = sandbox();
    const bash = resolve({}, { platform: 'linux', env: { PATH: '' }, bundleRoot: f.emptyRoot }).bash;
    if (bash.source === 'missing') {
        assert.equal(bash.available, false);
        assert.match(bash.detail, /install bash with the distribution package manager/u);
        assert.doesNotMatch(bash.detail, /provision-shells/u, 'the Windows provisioner is not a POSIX remedy');
    } else {
        // A host that really has /bin/bash answers with the well-known rung instead.
        assert.equal(bash.source, 'well-known');
        assert.equal(bash.available, true);
    }
});

test('F344 Windows keeps bashPath authoritative in both directions', () => {
    const f = sandbox();
    const env = { PATH: f.binDir, Path: f.binDir };
    const present = resolve({ bashPath: f.onPath }, { platform: 'win32', env, bundleRoot: f.emptyRoot }).bash;
    assert.equal(present.source, 'config');
    assert.equal(present.available, true);
    const absent = resolve({ bashPath: f.missing }, { platform: 'win32', env, bundleRoot: f.emptyRoot }).bash;
    assert.equal(absent.source, 'config');
    assert.equal(absent.available, false, 'an unusable bashPath fails closed instead of falling through');
    assert.match(absent.detail, /does not exist/u);
});

test('F344 the Windows missing answer quotes the pinned payload cause and its own remedy', () => {
    const f = sandbox();
    const bash = resolve({}, { platform: 'win32', env: {}, bundleRoot: f.emptyRoot }).bash;
    assert.match(bash.detail, /is missing or unsupported/u);
    // With no readable manifest the pinned copy reports `no-manifest`, and `bashRemedy` answers
    // with the registry-free copy rather than silence.
    assert.match(bash.detail, /no readable plugin manifest/u);
    assert.match(bash.detail, /provision-shells/u);
    assert.match(bash.detail, /explicit absolute bashPath/u);
});

test('F344 publishBashTool false disables the rung before any platform branch', () => {
    const f = sandbox();
    for (const platform of ['win32', 'linux']) {
        const bash = resolveShells({ publishBashTool: false }, { bundleRoot: f.emptyRoot, env: {}, platform, arch: 'x64' }).bash;
        assert.equal(bash.source, 'disabled');
        assert.equal(bash.detail, 'publishBashTool is false');
    }
});

test('F344 resolve.js no longer carries the unreachable gate or the key as a parameter', () => {
    const source = fs.readFileSync(path.join(ROOT, 'lib/shells/resolve.js'), 'utf8');
    // The module comment names the legacy key on purpose; only the executable part must not read it.
    const code = source.replace(/\/\*[\s\S]*?\*\//gu, '');
    assert.doesNotMatch(code, /allowSystemShellFallback/u, 'the module body must not read the legacy key');
    assert.doesNotMatch(source, /allowSystemFallback/u, 'no fallback parameter survives');
    assert.doesNotMatch(source, /&& !posix/u, 'the win32-only gate is gone');
    assert.match(source, /function resolvePosixBash/u);
});
