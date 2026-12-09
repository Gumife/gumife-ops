import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { typeDrift } from '../../bin/check-types.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const script = join(root, 'bin', 'check-types.mjs');

/** A throwaway package: lib/<name>.js plus lib/<name>.d.ts. */
function fixture(files) {
    const dir = mkdtempSync(join(tmpdir(), 'ops-types-'));
    mkdirSync(join(dir, 'lib'), { recursive: true });
    for (const [name, text] of Object.entries(files))
        writeFileSync(join(dir, 'lib', name), text);
    return dir;
}

test('the real tree has no declaration the runtime does not keep', () => {
    const result = typeDrift(root);
    assert.deepEqual(result.stale, []);
    assert.ok(result.modules > 100, 'the check reads the whole tree, not a corner');
    assert.ok(result.declarations > 500, 'the check sees the declarations it should');
});

test('a declaration left behind after the export was removed is reported', () => {
    const dir = fixture({
        'gone.js': 'export const kept = 1;\n',
        'gone.d.ts': 'export declare const kept: number;\nexport declare function removed(): void;\n',
    });
    try {
        const result = typeDrift(dir);
        assert.deepEqual(result.stale, [{ file: join('lib', 'gone.d.ts'), name: 'removed' }]);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('interfaces and type aliases are exempt: they have no runtime counterpart', () => {
    const dir = fixture({
        'types.js': 'export const value = 1;\n',
        'types.d.ts': 'export interface Shape { a: number }\nexport type Alias = string;\nexport declare const value: number;\n',
    });
    try {
        assert.deepEqual(typeDrift(dir).stale, []);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a declaration without a sibling module is skipped, not reported', () => {
    const dir = fixture({ 'only-types.d.ts': 'export declare const lonely: number;\n' });
    try {
        const result = typeDrift(dir);
        assert.deepEqual(result.stale, []);
        assert.equal(result.modules, 0);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the command names every stale declaration and exits non-zero', () => {
    const dir = fixture({
        'a.js': 'export function kept() {}\n',
        'a.d.ts': 'export declare function kept(): void;\nexport declare function gone(): void;\n',
    });
    try {
        const run = spawnSync(process.execPath, [script, '--root', dir], { encoding: 'utf8' });
        assert.equal(run.status, 1);
        assert.match(run.stdout, /STALE lib[/\\]a\.d\.ts: gone/);
        assert.match(run.stderr, /Type drift: 1 declaration/);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a clean tree passes through the command', () => {
    const run = execFileSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
    assert.match(run, /Types agree: \d+ declarations across \d+ modules/);
});
