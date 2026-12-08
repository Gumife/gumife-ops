// The bake that produces lib/client.js (bin/build-client.mjs) had no test of its own: the
// shipped bundle was a frozen artifact and the structural check only compared shapes. Now
// that the checkout can rebake, the packer itself is the thing to pin — a wrong closing
// brace still produced a file whose module markers and exports parsed, and the page would
// have gone blank at runtime.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

import { CLIENT_MODULES, buildClient, importsFor, renderBundle } from '../../bin/build-client.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const checker = join(root, 'bin', 'build-client.mjs')
const hasTsc = spawnSync('tsc', ['--version'], { encoding: 'utf8', shell: process.platform === 'win32' }).status === 0

test('importsFor maps only relative specifiers that name a bundled module', () => {
    const table = importsFor('client/row-form.js', 'const a = require("./forms.js"); const b = require("react"); const c = require("../blocks/gone.js");')
    assert.deepEqual(table, { './forms.js': 'client/forms.js' })
})

test('renderBundle closes every brace and parses', () => {
    const compiled = Object.fromEntries(CLIENT_MODULES.map((id) => [id, '"use strict";\nexports.x = 1;\n']))
    const text = renderBundle(compiled)
    assert.match(text, /\}\}\};\nconst cache=/)
    assert.doesNotThrow(() => new Function(text), 'the rendered bundle must parse')
    for (const id of CLIENT_MODULES) assert.ok(text.includes('"' + id + '":{imports:'), id + ' is missing')
})

test('renderBundle refuses a module body that does not parse', () => {
    const compiled = Object.fromEntries(CLIENT_MODULES.map((id) => [id, 'exports.x = ;\n']))
    assert.throws(() => renderBundle(compiled), /does not parse/)
})

test('the checked-in bundle is what the sources bake to', { skip: !hasTsc && 'tsc is not on PATH' }, () => {
    const built = buildClient({ root })
    const onDisk = readFileSync(join(root, 'lib', 'client.js'), 'utf8')
    assert.equal(built, onDisk, 'lib/client.js is stale: run npm run build:client')
})

test('--check passes on a matching bundle and fails on a stale one', { skip: !hasTsc && 'tsc is not on PATH' }, () => {
    const fixture = mkdtempSync(join(tmpdir(), 'dsh-ops-bake-'))
    try {
        mkdirSync(join(fixture, 'lib', 'client'), { recursive: true })
        mkdirSync(join(fixture, 'lib', 'settings'), { recursive: true })
        mkdirSync(join(fixture, 'lib', 'local'), { recursive: true })
        for (const id of CLIENT_MODULES) {
            const target = join(fixture, 'lib', id);
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, 'export const value = 1;\n');
        }
        const run = () => spawnSync(process.execPath, [checker, '--check', '--root', fixture], { encoding: 'utf8' })
        const missing = run()
        assert.equal(missing.status, 1)
        assert.match(missing.stderr, /stale/)
        const build = spawnSync(process.execPath, [checker, '--root', fixture], { encoding: 'utf8' })
        assert.equal(build.status, 0, build.stderr)
        const upToDate = run()
        assert.equal(upToDate.status, 0, upToDate.stderr)
        assert.match(upToDate.stdout, /up to date/)
        writeFileSync(join(fixture, 'lib', 'client', 'forms.js'), 'export const value = 2;\n')
        assert.equal(run().status, 1)
    }
    finally {
        rmSync(fixture, { recursive: true, force: true })
    }
})
