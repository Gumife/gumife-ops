#!/usr/bin/env node
/**
 * `npm pack` / `npm publish` build the checkout before the tarball is assembled.
 *
 * `scripts/` and the build toolchain are repository-only: `files` never publishes
 * them. An installed or unpacked package already carries a finished `lib/`, so
 * packing it must not fail on a build script that is not there (#713).
 *
 * A checkout is recognised by `scripts/` being present. This fork's checkouts have
 * no `scripts/build.mjs` at all (lib/client.js is a frozen artifact; see FORK-NOTES.md),
 * so packing here ships `lib/` exactly as it sits on disk — which used to happen in
 * silence. It still packs, but it now says so, names the gates that do apply, and
 * leaves the exit code alone.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const scripts = path.join(root, 'scripts')
const build = path.join(scripts, 'build.mjs')

if (!existsSync(build)) {
    if (existsSync(scripts))
        console.error([
            'dsh-gumife-ops: this checkout has no scripts/build.mjs, so nothing is rebuilt.',
            'The tarball carries lib/ exactly as it sits on disk; the client bundle is frozen',
            'and cannot be regenerated here (FORK-NOTES.md). The gates for a payload leaving',
            'this way are `npm run verify:release` and `npm run check:client`.',
        ].join('\n'))
    process.exit(0)
}

const steps = [
  ['scripts/build.mjs'],
  ['scripts/lib/build/niubash.mjs', '--check'],
]

for (const [script, ...args] of steps) {
  const result = spawnSync(process.execPath, [path.join(root, script), ...args], {
    cwd: root, stdio: 'inherit', windowsHide: true,
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
