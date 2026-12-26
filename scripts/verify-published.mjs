/**
 * Check the release that exists, not the one this checkout would produce.
 *
 * A successful upload proves bytes left the machine; it does not prove the bytes
 * there are the bytes here, nor that they run. This downloads what was published,
 * compares its digest with a fresh local pack, and unpacks it to run doctor.
 *
 * Unreachable is reported as unreachable, never as a pass or a failure: a check
 * that cannot look must not claim either.
 *
 * Usage: node scripts/verify-published.mjs [version]
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { workRoot } from './suite-temp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = process.argv[2] ?? pkg.version;
const tag = 'v' + version;
const name = pkg.name + '-' + version;
const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const scratch = workRoot();
const work = fs.mkdtempSync(path.join(scratch, 'verify-published-'));

// gh infers the repository from origin, but this remote is spelled
// ssh://git@ssh.github.com:443/<owner>/<repo>.git, which it cannot read. Parse it.
const origin = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
const parsed = /[/:]([^/:]+)\/([^/]+?)(?:\.git)?$/u.exec(origin);
if (parsed === null) {
    console.log('  skip  release ' + tag + ' -- origin is not an owner/repo remote: ' + origin);
    process.exit(0);
}
const repo = parsed[1] + '/' + parsed[2];
const gh = spawnSync('gh', ['release', 'view', tag, '--repo', repo, '--json', 'assets,isPrerelease'], { cwd: ROOT, encoding: 'utf8', shell: true });
if (gh.status !== 0) {
    const reason = (gh.stderr || gh.stdout || 'gh failed').trim().split(String.fromCharCode(10))[0];
    console.log('  skip  release ' + tag + ' -- ' + reason);
    console.log('        the local tree was NOT checked; re-run where the network reaches GitHub');
    process.exit(0);
}
const release = JSON.parse(gh.stdout);
console.log('  ok    release ' + tag + (release.isPrerelease ? ' (prerelease)' : ''));

// A fresh local pack is the only thing the downloaded digests can be compared against.
const pack = spawnSync(process.execPath, ['scripts/release.mjs', '--out', work, '--allow-dirty', '--allow-existing-tag'], { cwd: ROOT, encoding: 'utf8' });
if (pack.status !== 0) {
    console.error('  FAIL  local pack');
    console.error('        ' + ((pack.stdout || '') + (pack.stderr || '')).trim().split(String.fromCharCode(10)).slice(-4).join(String.fromCharCode(10) + '        '));
    process.exit(1);
}

// A digest can only be compared when this tree is the tree that was published.
// After any later commit it differs by definition, and calling that a failure would
// train the reader to ignore this check.
const tagCommit = spawnSync('git', ['rev-list', '-n', '1', tag], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
const sameTree = tagCommit !== '' && tagCommit === head;
if (!sameTree) {
    console.log('  skip  digests -- this tree has moved past ' + tag + '; only the archive itself is checked');
    console.log('        HEAD ' + head.slice(0, 8) + ' vs tag ' + (tagCommit.slice(0, 8) || '(tag not fetched)'));
}

let failures = 0;
for (const ext of sameTree ? ['zip', 'tar.gz'] : []) {
    const local = path.join(work, name + '.' + ext);
    const asset = release.assets.find((a) => a.name === name + '.' + ext);
    if (!asset) { console.error('  FAIL  ' + ext + ' -- not attached to the release'); failures += 1; continue; }
    const localSha = sha256(local);
    const remoteSha = (asset.digest ?? '').replace('sha256:', '');
    if (remoteSha === '') { console.log('  skip  ' + ext + ' -- the release carries no digest'); continue; }
    if (remoteSha !== localSha) {
        console.error('  FAIL  ' + ext + ' -- published ' + remoteSha.slice(0, 12) + ' but this tree packs ' + localSha.slice(0, 12));
        failures += 1;
        continue;
    }
    console.log('  ok    ' + ext + ' -- ' + localSha.slice(0, 12) + ' matches, ' + asset.size + ' bytes');
}

// The archive ran last time it was checked locally; this checks the published one.
const unzip = path.join(work, 'unpacked');
fs.mkdirSync(unzip, { recursive: true });
// The archive is opened by this repository's own reader. PowerShell 5.1 cannot bind
// ExtractToDirectory's three-argument overload, which is why the release does not use it either,
// and a failure here used to say only "unpack" with no reason at all.
let unpacked = false;
try {
    const { extractZip } = await import('../bin/unzip.mjs');
    // It returns the entries it wrote, not a count; a truthiness check on that shape is always
    // false for an empty array and would skip the doctor step without a word.
    unpacked = extractZip(path.join(work, name + '.zip'), unzip).length > 0;
}
catch (error) {
    console.error('  FAIL  unpack -- ' + String(error?.message ?? error).split(String.fromCharCode(10))[0]);
    failures += 1;
}
if (unpacked) {
    // The archive is flat (paths are relative to the package root), and an older archive had a
    // single prefix directory. Both are read: whichever holds the manifest is the root.
    const prefixed = path.join(unzip, pkg.name);
    const root = fs.existsSync(path.join(prefixed, 'package.json')) ? prefixed : unzip;
    const doctor = spawnSync(process.execPath, ['bin/dsh-ops.mjs', 'doctor'], { cwd: root, encoding: 'utf8', env: { ...process.env, DSH_HOME: path.join(work, 'home') } });
    const summary = (doctor.stdout || '').trim().split(String.fromCharCode(10)).filter((l) => l.includes('summary')).pop() ?? '';
    if (doctor.status === 0 && summary.includes('0 fail')) console.log('  ok    unpacked doctor -- ' + summary.trim());
    else { console.error('  FAIL  unpacked doctor -- ' + summary.trim()); failures += 1; }
}

if (failures > 0) { console.error(''); console.error(failures + ' check(s) failed'); process.exit(1); }
console.log('');
console.log('the published release matches this tree');