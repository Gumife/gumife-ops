// A verified directory that no longer resolves is not verified (F172).
//
// The confined child gets a PATH built from the private MSYS tree, and PATH_DIRS is exactly what
// treeDigest() hashes. The inherited PATH used to sit between usr/bin and ucrt64/bin/cmd, so a stale
// or hostile git.exe, tar.exe or find.exe earlier on the process PATH won over the copy that had just
// been checked — the hashes covered two directories that could never be reached.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { privateRuntimePath } from '../../lib/bash-ipc.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name) => readFileSync(path.join(root, 'lib', name), 'utf8');
const target = path.join(path.sep === '\\' ? 'C:\\cache' : '/cache', 'bash-ipc', 'abc');
const inherited = ['C:\\Windows\\system32', 'C:\\tools\\git\\cmd', '', 'C:\\node'].join(path.delimiter);

test('the three verified directories come before anything inherited', () => {
    const entries = privateRuntimePath(target, inherited).split(path.delimiter);
    assert.deepEqual(entries.slice(0, 3), [
        path.join(target, 'usr', 'bin'),
        path.join(target, 'ucrt64', 'bin'),
        path.join(target, 'cmd'),
    ]);
    assert.ok(entries.slice(3).every((entry) => !entry.startsWith(target)), 'no verified directory may appear twice');
});

test('the inherited PATH survives, minus its empty entries', () => {
    const entries = privateRuntimePath(target, inherited).split(path.delimiter);
    assert.deepEqual(entries.slice(3), ['C:\\Windows\\system32', 'C:\\tools\\git\\cmd', 'C:\\node']);
});

test('every inherited entry loses to every verified copy', () => {
    const entries = privateRuntimePath(target, inherited).split(path.delimiter);
    const verified = new Set(entries.slice(0, 3));
    const firstInherited = entries.findIndex((entry) => !verified.has(entry));
    assert.equal(firstInherited, 3, 'an inherited directory resolved before a verified one');
    // What the order means in practice: the inherited git directory is searched only after the copy
    // the verification covers, so a stale or tampered git.exe there cannot win.
    assert.ok(entries.indexOf(path.join(target, 'cmd')) < entries.indexOf('C:\\tools\\git\\cmd'));
});

test('a missing inherited PATH still yields the verified three', () => {
    assert.deepEqual(privateRuntimePath(target, '').split(path.delimiter), [
        path.join(target, 'usr', 'bin'),
        path.join(target, 'ucrt64', 'bin'),
        path.join(target, 'cmd'),
    ]);
});

test('PATH_DIRS stays the verified list, and the child is the only reader', () => {
    const source = read('bash-ipc.js');
    assert.match(source, /const PATH_DIRS = \['usr\/bin', 'ucrt64\/bin', 'cmd'\]/u);
    assert.match(source, /return \[\.\.\.PATH_DIRS\.map\(directory => path\.join\(target, \.\.\.directory\.split\('\/'\)\)\),/u);
    assert.equal(source.split('privateRuntimePath(').length - 1, 2, 'one definition and the child env');
});
