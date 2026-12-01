// L24: credentialRoots() is what the worker receives as deny_roots. Its doc claimed only the
// directory-shaped suffixes were handed over, while the code handed over every suffix — so a
// recursive listing of the home directory would disclose .npmrc/.netrc/.git-credentials by name.
// These assertions pin the behaviour the docstring now states, and keep the dead "dir only"
// subdivision from coming back without a decision.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CREDENTIAL_SUFFIXES, DENY_ENV, credentialPath, credentialRoots } from '../../lib/credential-policy.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => {
    if (condition) { passed += 1; console.log('ok   ' + name); }
    else { failures.push(name); console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail)); }
};
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-cred-'));
const at = (suffix) => path.join(home, ...suffix.split('/'));
const slashed = (value) => path.resolve(value).split(path.sep).join('/');
const roots = credentialRoots({ home, env: {} });
const norm = roots.map(slashed);

// The list itself: directories, and the files that live directly in home.
const fileShaped = ['.docker/config.json', '.netrc', '_netrc', '.git-credentials', '.npmrc', '.pypirc',
    '.dsh/.credentials.yaml', '.dsh/.credentials.yml'];
ok('L24 the list still names eight file-shaped entries', CREDENTIAL_SUFFIXES.filter(s => fileShaped.includes(s)).length === 8,
    CREDENTIAL_SUFFIXES.filter(s => fileShaped.includes(s)).join(', '));
for (const suffix of fileShaped)
    ok('L24 a file-shaped suffix is a deny root: ' + suffix, norm.includes(slashed(at(suffix))), norm.join(' | '));
for (const suffix of ['.ssh', '.aws', '.azure', '.config/gcloud', '.kube'])
    ok('L24 a directory suffix is a deny root: ' + suffix, norm.includes(slashed(at(suffix))), norm.join(' | '));
ok('L24 every suffix becomes a root', CREDENTIAL_SUFFIXES.every(s => norm.includes(slashed(at(s)))),
    CREDENTIAL_SUFFIXES.filter(s => !norm.includes(slashed(at(s)))).join(', '));
ok('L24 roots are deduplicated', new Set(norm).size === norm.length, String(norm.length));

// Why the file-shaped roots matter: the fence is per path, and the ancestor stays walkable.
const verdict = (target) => credentialPath(target, { home, env: {} });
ok('L24 a credential file is refused', verdict(at('.npmrc')).denied === true, JSON.stringify(verdict(at('.npmrc'))));
ok('L24 and it reports the suffix that matched', verdict(at('.npmrc')).matched === '.npmrc', JSON.stringify(verdict(at('.npmrc'))));
ok('L24 a child of a directory root is refused', verdict(at('.ssh/id_ed25519')).denied === true);
ok('L24 the home directory itself is not denied', verdict(home).denied === false, JSON.stringify(verdict(home)));
ok('L24 .config is not denied, only .config/gcloud', verdict(at('.config')).denied === false && verdict(at('.config/gcloud/x')).denied === true);
ok('L24 a look-alike name is not denied', verdict(at('.npmrc2')).denied === false && verdict(at('.ssh-notes')).denied === false,
    JSON.stringify([verdict(at('.npmrc2')), verdict(at('.ssh-notes'))]));

// The operator escape hatch still widens the set, absolute and home-relative alike.
const extra = credentialRoots({ home, env: { [DENY_ENV]: [path.join(home, 'secrets.txt'), 'custom/dir'].join(path.delimiter) } });
const extraNorm = extra.map(slashed);
ok('L24 an absolute env entry is a root', extraNorm.includes(slashed(path.join(home, 'secrets.txt'))), extraNorm.join(' | '));
ok('L24 a relative env entry resolves below home', extraNorm.includes(slashed(path.join(home, 'custom/dir'))), extraNorm.join(' | '));
ok('L24 an env entry repeating a suffix adds no second copy',
    extraNorm.filter(r => r === slashed(at('.npmrc'))).length === 1, extraNorm.join(' | '));

// Source guard: the dead "directory-shaped only" subdivision must not be reintroduced silently.
const policy = fs.readFileSync(new URL('../../lib/credential-policy.js', import.meta.url), 'utf8');
ok('L24 no directory-only suffix list survives', !/CREDENTIAL_DIR_SUFFIXES/u.test(policy));
ok('L24 the docstring states the file-shaped case', /file-shaped ones included/u.test(policy));

fs.rmSync(home, { recursive: true, force: true });
console.log('');
console.log(passed + ' passed, ' + failures.length + ' failed');
if (failures.length > 0) {
    console.log('failed: ' + failures.join('; '));
    process.exit(1);
}
