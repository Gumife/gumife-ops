/**
 * How far behind upstream this fork is, and where it matters.
 *
 * There is no common ancestor: this fork began as a pristine snapshot commit, so
 * commit counts against upstream are meaningless (every upstream commit looks
 * unreachable) and a three-dot diff silently returns nothing. Two whole trees can
 * still be compared, which is what this does.
 *
 * Usage: node scripts/upstream-report.mjs
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
const REF = 'upstream/main';

if (git('rev-parse', '--verify', '--quiet', REF).status !== 0) {
    console.error('no ' + REF + ' ref. Add the remote and fetch it:');
    console.error('  git remote add upstream <url> && git fetch upstream');
    process.exit(2);
}

const version = (ref) => {
    const r = git('show', ref + ':package.json');
    if (r.status !== 0) return '?';
    try { return JSON.parse(r.stdout).version; } catch { return '?'; }
};
const root = git('rev-list', '--max-parents=0', 'HEAD').stdout.trim().split(String.fromCharCode(10))[0];
const base = git('show', '-s', '--format=%s', root).stdout.trim();

console.log('upstream declares ' + version(REF) + '; this fork started from:');
console.log('  ' + base);
console.log('');

// Two trees, no ancestry needed. --name-status also shows files only one side has.
const diff = git('diff', '--name-status', 'HEAD', REF).stdout.trim();
const rows = diff === '' ? [] : diff.split(String.fromCharCode(10)).map((line) => {
    const parts = line.split('\t');
    return { status: parts[0], file: parts[1] };
});
const buckets = [['lib/', 0], ['native/', 0], ['test/', 0], ['docs/', 0], ['other', 0]];
for (const row of rows) {
    const hit = buckets.find(([prefix]) => prefix !== 'other' && row.file.startsWith(prefix));
    (hit ?? buckets[buckets.length - 1])[1] += 1;
}
console.log('files differing from upstream: ' + rows.length);
for (const [label, n] of buckets) if (n > 0) console.log('  ' + label.padEnd(8) + String(n).padStart(5));

const onlyUpstream = rows.filter((r) => r.status === 'A');
if (onlyUpstream.length > 0) {
    console.log('');
    console.log('upstream has, this fork does not (' + onlyUpstream.length + '):');
    for (const row of onlyUpstream.slice(0, 10)) console.log('  ' + row.file);
    if (onlyUpstream.length > 10) console.log('  ... ' + (onlyUpstream.length - 10) + ' more');
}

const tags = git('tag', '--list', 'upstream-*').stdout.trim();
if (tags !== '') console.log('' + String.fromCharCode(10) + 'tags recording picked upstream drops:' + String.fromCharCode(10) + tags.split(String.fromCharCode(10)).map((t) => '  ' + t).join(String.fromCharCode(10)));