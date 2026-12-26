#!/usr/bin/env node
/**
 * One command from "the tree is ready" to "a verified archive exists".
 *
 * MAINTENANCE.md section 7 lists these steps for a human. This is that list made
 * executable, because the three release incidents this fork has had were each a
 * skipped line rather than a wrong decision: a payload built from older sources, an
 * archive whose receipts named the previous version, and an archive that was
 * uploaded without ever being unpacked.
 *
 * Read-only checks run in every mode. Packing, unpacking and uploading are what
 * --dry-run skips; that is the mode for CI and for a pre-commit sanity check.
 *
 *   node scripts/release.mjs --dry-run
 *   node scripts/release.mjs                 # builds both archives into .scratch
 *   node scripts/release.mjs --upload        # ...and pushes them with gh
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { collect, writeTarGz, writeZip } from '../bin/zip.mjs'
import { fileURLToPath } from 'node:url'
import { extractZip } from '../bin/unzip.mjs'
import { parseArgs } from 'node:util'
import { workRoot } from './suite-temp.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { values } = parseArgs({ options: {
    'dry-run': { type: 'boolean', default: false },
    'allow-dirty': { type: 'boolean', default: false },
    'allow-existing-tag': { type: 'boolean', default: false },
    out: { type: 'string' },
    upload: { type: 'boolean', default: false },
} })
const dryRun = values['dry-run']
const outDir = path.resolve(values.out ?? path.join(ROOT, '..', '.scratch'))

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

function run(command, args, options = {}) {
    return spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', shell: false, ...options })
}
function ok(name, detail) {
    console.log('  ok    ' + name + (detail ? ' -- ' + detail : ''))
}
/** A failed step names the command that fixes it, not just the symptom. */
function die(name, problem, next) {
    console.error('');
    console.error('  FAIL  ' + name);
    console.error('        ' + problem);
    if (next) console.error('        next: ' + next);
    process.exit(1)
}
function nodeTest(file) {
    const r = run(process.execPath, ['--test', file])
    if (r.status !== 0) die(path.basename(file), (r.stdout + r.stderr).trim().split('\n').slice(-6).join('\n        '))
    ok(path.basename(file), 'green')
}
const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const mb = (bytes) => (bytes / 1048576).toFixed(1) + ' MB'

console.log('release ' + pkg.name + '@' + pkg.version + (dryRun ? '  (dry run)' : ''))

// 1. What gets archived is what is committed. git archive reads HEAD, so a dirty
// tree produces an archive that silently omits the change under review.
const dirty = run('git', ['status', '--porcelain']).stdout.trim()
if (dirty && !values['allow-dirty'])
    die('working tree', 'uncommitted changes: git archive would publish the last commit, not this tree', 'commit first, or pass --allow-dirty if that is what you want')
ok('working tree', dirty ? 'dirty, allowed explicitly' : 'clean')

// 2. Two files declare the version and both are shipped.
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'dsh-plugin.json'), 'utf8'))
if (manifest.version !== pkg.version)
    die('version', 'package.json says ' + pkg.version + ', dsh-plugin.json says ' + manifest.version, 'edit both')
ok('version', pkg.version + ' in both manifests')

// 2b. A published tag is immutable in practice: people already downloaded that
// archive, so shipping different bytes under the same version makes the version
// number a lie. Checked with gh, and skipped when gh cannot answer.
if (!values['allow-existing-tag']) {
    const tag = 'v' + pkg.version
    const known = run('gh', ['release', 'view', tag, '--repo', 'Gumife/dsh-gumife-ops', '--json', 'tagName'])
    if (known.status === 0)
        die('tag ' + tag, 'already published: the archive would change under a version people have downloaded', 'bump the version, add its changelog section, and accept the payload receipts for it')
    ok('tag', tag + ' is not published yet')
}

// 3. The changelog section and the receipt acceptance are assertions, not prose.
nodeTest('test/local/changelog-version.test.mjs')
nodeTest('test/local/provenance-receipts.test.mjs')

// 4. Scope closure: declared targets, resolver and os/cpu must agree.
const closure = run(process.execPath, ['bin/check-release.mjs'])
if (closure.status !== 0) {
    // The last lines of a Node crash are stack frames; the sentence that says what went
    // wrong is the first one. Keep both ends, because a stack is still useful.
    const lines = (closure.stderr || closure.stdout).trim().split('\n');
    const detail = lines.length > 8 ? [...lines.slice(0, 5), '…', ...lines.slice(-2)] : lines;
    die('check-release', detail.join('\n        '));
}
ok('check-release', 'scope, components and dependencies agree')

// 5. The payload on disk must match its receipt, which step 3 just proved current. A checkout
// carries no payload: the bytes are built or downloaded and never committed, because they are
// 166 MB of other people's binaries and would make every clone pay for them. Publishing
// therefore happens where a payload exists -- CI stages one, and so does a local build.
if (!fs.existsSync(path.join(ROOT, 'runtime')))
    die('payload', 'this checkout carries no runtime/',
        'node bin/native-runtime.mjs stage --input <dir> --platform win32-x64 first, or publish from the workflow');
const staged = run(process.execPath, ['bin/native-runtime.mjs', 'check', '--staged'])
if (staged.status !== 0) die('payload', (staged.stderr || staged.stdout).trim().split('\n').slice(-4).join('\n        '), 'scripts/build-native-worker.sh install')
ok('payload', 'staged receipts match the bytes on disk')

// The notes are a file in the repository, not a paragraph retyped into the web form.
// Written that way they are reviewable before publishing and identical to what the
// workflow will upload.
const notesFile = path.join(ROOT, 'docs', 'releases', 'v' + pkg.version + '.md')
if (!fs.existsSync(notesFile))
    die('release notes', 'no notes for v' + pkg.version + ' at docs/releases/v' + pkg.version + '.md', 'write them first; the publish workflow uploads this file')
ok('release notes', 'docs/releases/v' + pkg.version + '.md')

if (dryRun) {
    console.log('');
    console.log('dry run: skipping pack, unpack and upload')
    process.exit(0)
}

// 6. Pack what is on disk. HEAD stopped describing the release once the payload moved out of
// git: it is built or downloaded, never committed, because it is 166 MB of other people's
// binaries. `package.json` names the set either way, so the archive and the npm tarball agree
// about what ships, and `git archive` (which can only see tracked files) is no longer used.
fs.mkdirSync(outDir, { recursive: true })
const whitelist = pkg.files.filter((entry) => !entry.startsWith('!'))
const denied = pkg.files.filter((entry) => entry.startsWith('!')).map((entry) => entry.slice(1))
const under = (rel, base) => rel === base || rel.startsWith(base.replace(/\/$/, '') + '/')
const entries = collect(ROOT, {
    // `package.json` is implied: npm always carries it, and it is not listed in `files`. Without
    // this the archive unpacked into a tree with no manifest, which the check below reported as
    // "found bin, catalogs, docs" and nothing else.
    include: (rel) => rel === 'package.json'
        || (!denied.some((deny) => under(rel, deny)) && whitelist.some((want) => under(rel, want))),
    exclude: (rel) => /(^|\/)(\.git|node_modules|target)(\/|$)/u.test(rel) || /\.(bak-|old-)/u.test(rel),
})
if (entries.length === 0)
    die('pack contents', 'the whitelist matched no files, so the archive would be empty')
const archives = []
for (const ext of ['zip', 'tar.gz']) {
    const file = path.join(outDir, pkg.name + '-' + pkg.version + '.' + ext)
    fs.rmSync(file, { force: true })
    if (ext === 'zip') writeZip(entries, file)
    else writeTarGz(entries, file)
    const bytes = fs.statSync(file).size
    archives.push({ file, ext, bytes, sha: sha256(file) })
    ok('pack ' + ext, mb(bytes) + ' ' + path.basename(file))
}
const listing = run('tar', ['-tzf', archives.find((a) => a.ext === 'tar.gz').file]).stdout
if (listing.includes('niubash/winuxcmd'))
    die('pack contents', 'the archive carries the Niubash payload it is supposed to exclude')

// 7. Unpack and run it. A green pack proves bytes exist, not that they work, and
// the receipt mismatch that shipped once was only visible from inside the zip.
const scratch = workRoot()
const unpacked = fs.mkdtempSync(path.join(scratch, 'release-unpack-'))
const home = fs.mkdtempSync(path.join(scratch, 'release-home-'))
try {
    const zip = archives.find((a) => a.ext === 'zip').file
    // The archive is opened by bin/unzip.mjs, not by a packaged tool: on a runner the
    // Windows PowerShell could not bind its ExtractToDirectory overload and the bsdtar it
    // ships aborted on this repository s non-ASCII file names. A gate that depends on which
    // unpacker a runner happens to have is not a gate.
    try {
        extractZip(zip, unpacked)
    }
    catch (error) {
        die('unpack', error instanceof Error ? error.message : String(error), 'the archive must be readable by bin/unzip.mjs')
    }
    // A zip expander may or may not keep the prefix `git archive --prefix` writes. This
    // only surfaced on a runner, as ENOENT on package.json with a successful exit status,
    // so probe for the prefix instead of assuming it, and name what was found on failure.
    const tree = fs.existsSync(path.join(unpacked, pkg.name)) ? path.join(unpacked, pkg.name) : unpacked
    const manifest = path.join(tree, 'package.json')
    if (!fs.existsSync(manifest))
        die('unpack', 'no package.json under ' + unpacked + '; found ' + (fs.readdirSync(unpacked).slice(0, 5).join(', ') || 'nothing'), 'check the archive layout')
    const inner = JSON.parse(fs.readFileSync(manifest, 'utf8'))
    if (inner.version !== pkg.version) die('unpacked version', 'archive carries ' + inner.version + ', expected ' + pkg.version)
    const env = { ...process.env, DSH_HOME: home }
    const doctor = run(process.execPath, ['bin/dsh-ops.mjs', 'doctor'], { cwd: tree, env })
    if (doctor.status !== 0) die('unpacked doctor', (doctor.stdout + doctor.stderr).trim().split('\n').slice(-4).join('\n        '))
    const summary = doctor.stdout.split('\n').find((line) => line.includes('summary')) ?? ''
    if (!/0 fail/u.test(summary)) die('unpacked doctor', 'reported a failure: ' + summary.trim())
    ok('unpacked doctor', summary.trim())
    const provision = run(process.execPath, ['bin/dsh-ops.mjs', 'provision-shells', '--bash', '--dry-run'], { cwd: tree, env })
    if (provision.status !== 0) die('unpacked provision-shells', (provision.stdout + provision.stderr).trim().split('\n').slice(-3).join('\n        '))
    ok('unpacked provision-shells', provision.stdout.split('\n')[0].trim())
    const worker = path.join(tree, 'runtime', process.platform + '-' + process.arch, process.platform === 'win32' ? 'dsh-ops-worker.exe' : 'dsh-ops-worker')
    if (!fs.existsSync(worker)) die('unpacked worker', 'absent for this host: ' + path.relative(tree, worker))
    const ran = spawnSync(worker, [], { input: '', encoding: 'utf8', timeout: 60000 })
    if (ran.status !== 0) die('unpacked worker', 'exited ' + ran.status + ': ' + (ran.stderr || '').slice(0, 200))
    ok('unpacked worker', 'runs on this host')
}
finally {
    fs.rmSync(unpacked, { recursive: true, force: true })
    fs.rmSync(home, { recursive: true, force: true })
}

// 8. Report, and optionally publish. The release notes carry the digests, so
// printing them last keeps both in one place.
console.log('');
console.log('archives')
for (const a of archives) console.log('  ' + path.basename(a.file) + '  ' + a.bytes + ' bytes  ' + a.sha)

if (values.upload) {
    const tag = 'v' + pkg.version
    const files = archives.map((a) => a.file)
    const up = run('gh', ['release', 'upload', tag, ...files, '--clobber', '--repo', 'Gumife/dsh-gumife-ops'])
    if (up.status !== 0) die('gh upload', (up.stderr || up.stdout).trim(), 'create the release first: gh release create ' + tag + ' --notes-file <notes>')
    const view = run('gh', ['release', 'view', tag, '--repo', 'Gumife/dsh-gumife-ops', '--json', 'assets'])
    for (const a of archives) {
        const asset = (JSON.parse(view.stdout).assets ?? []).find((entry) => entry.name === path.basename(a.file))
        if (!asset) die('gh upload', 'the release does not list ' + path.basename(a.file))
        if (asset.digest !== 'sha256:' + a.sha) die('gh upload', asset.name + ' digest ' + asset.digest + ' differs from the local ' + a.sha, 're-upload with --clobber')
    }
    ok('gh upload', 'digests match the local archives')
}
else {
    console.log('');
    console.log('next: update the digests in the release notes, then');
    console.log('  gh release create v' + pkg.version + ' ' + archives.map((a) => a.file).join(' ') + ' --notes-file <notes>')
}
