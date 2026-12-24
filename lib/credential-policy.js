/**
 * Credential locations the file tools refuse to touch.
 *
 * DSH's own filesystem layer does not fence these paths, so a tool that can
 * access any OS-readable file could hand a model the operator's API tokens and
 * private keys. The plugin's file surface is narrower than a general reader on
 * purpose: it is a repository tool, and none of its jobs need a credential file.
 *
 * The fence is on the PATH, not on one direction of access. A credential
 * location is refused as a read (a single path, a batch operation root, and every
 * child of a recursion), a write/edit/replace/remove target, or a copy/move
 * destination, including under danger-full-access. The key remains named
 * `denyCredentialReads` for compatibility: only its name is read-only.
 *
 * @module dsh-ops/credential-policy
 */
import fs from 'node:fs';
import path from 'node:path';
/** Environment variable naming extra denied paths, separated by the platform delimiter. */
export const DENY_ENV = 'DSH_OPS_DENY_READ';
/**
 * Credential files and directories, as path suffixes below the user's home.
 *
 * A suffix is matched on whole path components, case-insensitively, so
 * `~/.ssh/id_ed25519` is denied by `~/.ssh` and a file merely named
 * `ssh-notes.txt` is not.
 * @type {readonly string[]}
 */
export const CREDENTIAL_SUFFIXES = Object.freeze([
    '.ssh',
    '.aws',
    '.azure',
    '.config/gcloud',
    '.kube',
    '.docker/config.json',
    '.netrc',
    '_netrc',
    '.git-credentials',
    '.npmrc',
    '.pypirc',
    '.dsh/.credentials.yaml',
    '.dsh/.credentials.yml',
]);
/** Components that name a private key or a credential store wherever they live. */
const CREDENTIAL_NAMES = Object.freeze([
    /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.|$)/i,
    /(^|\/)[^/]*credentials[^/]*\.(json|ya?ml|ini)$/i,
    /(^|\/)service-account[^/]*\.json$/i,
    /(^|\/)\.env(\.|$)/i,
]);
/** The prefix inside a suffix that names a DSH-owned file rather than an OS-level store. */
const DSH_SUFFIX_PREFIX = '.dsh/';
/** The DSH home as the environment names it, or `undefined` when the environment does not name one. */
function envDshHome(env) {
    const raw = env?.DSH_HOME;
    return typeof raw === 'string' && raw.trim() !== '' ? path.resolve(raw) : undefined;
}
/**
 * The bases one suffix is resolved below, as `[base, prefix]` pairs.
 *
 * The user's home covers the OS-level stores (.ssh, .aws, .config/gcloud, …). A suffix that names
 * `.dsh/…` is a DSH-owned credential file, and a deployment may keep its DSH home somewhere else
 * through `DSH_HOME`; resolving that suffix only below the OS home fences a copy that may not be
 * the live one, while the live `<DSH_HOME>/.credentials.yaml` stays readable (F158). Both bases are
 * fenced, because the old copy can outlive the move.
 */
function suffixBases(resolvedHome, env) {
    const bases = [];
    if (typeof resolvedHome === 'string' && resolvedHome !== '')
        bases.push([resolvedHome, '']);
    const dshHome = envDshHome(env)
        ?? (typeof resolvedHome === 'string' && resolvedHome !== '' ? path.join(resolvedHome, '.dsh') : undefined);
    if (typeof dshHome === 'string' && dshHome !== '')
        bases.push([dshHome, DSH_SUFFIX_PREFIX]);
    return bases;
}
/** Extra suffixes from the environment, resolved once per call so a deployment can add its own. */
function configuredSuffixes(env) {
    const raw = env?.[DENY_ENV];
    if (typeof raw !== 'string' || raw.trim() === '')
        return [];
    return raw.split(path.delimiter).map(entry => entry.trim()).filter(entry => entry !== '');
}
/**
 * The extra denied locations from the environment, as `[comparisonForm, label]` pairs.
 *
 * An absolute entry is used as written; a relative one is resolved below the home.
 * Absolute entries work without a home. Labels stay internal and are never included in refusals.
 * @param {NodeJS.ProcessEnv} env - the environment to read.
 * @param {string|undefined} resolvedHome - the home directory for relative entries.
 * @returns {Array<[string, string]>} the comparison form and the entry as written.
 */
function configuredRoots(env, resolvedHome) {
    const roots = [];
    for (const entry of configuredSuffixes(env)) {
        if (path.isAbsolute(entry)) {
            roots.push([canonical(entry), entry]);
            continue;
        }
        if (typeof resolvedHome === 'string' && resolvedHome !== '')
            roots.push([canonical(path.join(resolvedHome, entry)), entry]);
    }
    return roots;
}
/**
 * Canonicalize a path for comparison: absolute, symlink-resolved where it
 * exists, and separator-normalized. A path that cannot be resolved is compared
 * as written, so a missing target is still matched by suffix.
 * @param {string} value - the path.
 * @returns {string} the comparison form.
 */
/**
 * Canonical forms already computed in this process, each paired with a cheap
 * fingerprint of the path's ancestor chain.
 *
 * One `realpathSync` per call is the largest remaining cost of a file call, and an agent
 * re-tests the same handful of paths constantly. A cached answer is therefore only
 * reused while the chain that produced it is unchanged: the fingerprint is the
 * per-ancestor `lstat` picture (link bit, type, size), which costs an order of
 * magnitude less than `realpath` and, crucially, changes the moment a component is
 * replaced by a junction or symlink after the first check. On mismatch the entry is
 * re-derived, so "test this path, then swap it for a link" no longer keeps the
 * earlier answer for the rest of the process.
 */
const canonicalCache = new Map();
const CANONICAL_CAP = 512;
function chainFingerprint(absolute) {
    const parts = [];
    let current = absolute;
    for (;;) {
        try {
            const st = fs.lstatSync(current);
            parts.push(`${st.isSymbolicLink() ? 'L' : st.isDirectory() ? 'D' : 'F'}${st.size}`);
        }
        catch (error) {
            parts.push(`X:${error?.code ?? 'err'}`);
        }
        const parent = path.dirname(current);
        if (parent === current)
            break;
        current = parent;
    }
    return parts.join('|');
}
function fingerprintOfSpellings(spellings) {
    return spellings.map(spelling => chainFingerprint(path.resolve(spelling))).join('\u0001');
}
function canonical(value) {
    const key = String(value);
    const absolute = path.resolve(key);
    const fingerprint = chainFingerprint(absolute);
    const hit = canonicalCache.get(key);
    if (hit !== undefined && hit.fingerprint === fingerprint) {
        // A Map keeps insertion order, so eviction below drops the oldest *inserted* key. Without
        // re-inserting on a hit, the paths every call touches are the ones an active cache drops
        // first, and each drop costs a realpath. Re-inserting makes it least-recently-used.
        canonicalCache.delete(key);
        canonicalCache.set(key, hit);
        return hit.resolved;
    }
    const resolved = canonicalUncached(key);
    if (canonicalCache.size >= CANONICAL_CAP)
        canonicalCache.delete(canonicalCache.keys().next().value);
    canonicalCache.set(key, { fingerprint, resolved });
    return resolved;
}
function canonicalUncached(value) {
    let resolved = path.resolve(value);
    try {
        resolved = fs.realpathSync.native(resolved);
    }
    catch {
        // Resolve the nearest existing parent too: a missing leaf below an 8.3
        // spelling must still compare against the canonical long credential root.
        const parent = path.dirname(resolved);
        if (parent !== resolved)
            resolved = path.join(canonicalUncached(parent), path.basename(resolved));
    }
    return resolved.split(path.sep).join('/');
}
/**
 * Whether one absolute path is inside a denied credential location.
 *
 * @param {string} candidate - the absolute path to test.
 * @param {object} [options] - comparison inputs.
 * @param {string} [options.home] - the home directory to resolve suffixes against.
 * @param {NodeJS.ProcessEnv} [options.env] - the environment to read extra entries from.
 * @returns {{denied: true, matched: string}|{denied: false}} the verdict and the suffix that matched.
 */
export function credentialPath(candidate, { home, env = process.env } = {}) {
    if (typeof candidate !== 'string' || candidate === '')
        return { denied: false };
    const target = canonical(candidate);
    const roots = deniedLocations(home ?? env?.HOME ?? env?.USERPROFILE, env);
    for (const [root, suffix] of roots) {
        const comparableTarget = target.toLowerCase();
        const comparableRoot = root.toLowerCase();
        if (comparableTarget === comparableRoot || comparableTarget.startsWith(`${comparableRoot}/`))
            return { denied: true, matched: suffix };
    }
    for (const pattern of CREDENTIAL_NAMES) {
        if (pattern.test(target))
            return { denied: true, matched: String(pattern) };
    }
    return { denied: false };
}
/**
 * The credential locations as absolute paths, for a caller that wants a
 * traversal to stay out of them rather than refuse one path.
 *
 * Every suffix is returned, file-shaped ones included. The worker does not
 * prune ancestors of a denied root; it compares each visited path against the
 * roots (`target == root || target.startsWith(root + '/')`) and skips the
 * match. So a root naming `.npmrc` skips that one file — the home directory
 * above it stays walkable — while a directory root such as `.ssh` skips its
 * whole subtree. Returning only the directory-shaped suffixes would make a
 * recursive listing of the home directory disclose the credential file names.
 * @param {object} [options] - the same inputs as {@link credentialPath}.
 * @returns {string[]} the absolute paths, deduplicated.
 */
/**
 * Memoized roots: canonicalising a dozen paths with `realpathSync` costs about
 * eight milliseconds, and every file call asks for the same list. The inputs are
 * the home directory and two environment values, so the key is exactly those.
 */
const rootsCache = new Map();
/**
 * The denied locations as `[canonicalPath, label]` pairs, computed once per environment,
 * tagged with a fingerprint over the candidate root spellings so a list computed before
 * a store moved (e.g. `~/.ssh` replaced by a junction) is re-derived instead of reused.
 *
 * Both the export and the per-path check use this list; computing it inside the per-path
 * check put thirteen `realpathSync` calls on every file call, which cost more than the
 * rest of the plugin's bookkeeping together.
 */
function deniedLocations(resolvedHome, env) {
    const key = [resolvedHome ?? '', env?.DSH_HOME ?? '', env?.[DENY_ENV] ?? ''].join('\u0000');
    const spellings = [];
    for (const suffix of CREDENTIAL_SUFFIXES)
        for (const [base, prefix] of suffixBases(resolvedHome, env)) {
            if (prefix !== '' && !suffix.startsWith(prefix))
                continue;
            spellings.push(path.join(base, prefix === '' ? suffix : suffix.slice(prefix.length)));
        }
    const memoized = rootsCache.get(key);
    if (memoized !== undefined && memoized.fingerprint === fingerprintOfSpellings(spellings))
        return memoized.pairs;
    const pairs = [];
    const seen = new Set();
    for (const suffix of CREDENTIAL_SUFFIXES) {
        for (const [base, prefix] of suffixBases(resolvedHome, env)) {
            if (prefix !== '' && !suffix.startsWith(prefix))
                continue;
            const root = canonical(path.join(base, prefix === '' ? suffix : suffix.slice(prefix.length)));
            if (seen.has(root))
                continue;
            seen.add(root);
            pairs.push([root, suffix]);
        }
    }
    for (const [root, label] of configuredRoots(env, resolvedHome)) {
        if (seen.has(root))
            continue;
        seen.add(root);
        pairs.push([root, label]);
    }
    // The list is derived from the current spellings, so a store that moved (or stopped
    // existing) since the previous call yields a new list rather than the earlier answer.
    rootsCache.set(key, { fingerprint: fingerprintOfSpellings(spellings), pairs });
    return pairs;
}
export function credentialRoots({ home, env = process.env } = {}) {
    const resolvedHome = home ?? env?.HOME ?? env?.USERPROFILE;
    return deniedLocations(resolvedHome, env).map(([root]) => root);
}
/**
 * The refusal a denied operation reports. The wording names the fence and the way
 * out, because "denied" without either invites a retry loop, and it names both
 * directions: a caller stopped from writing must not read the message as "reads
 * are fenced" (#204 P4).
 * Denied paths and matching rules are intentionally absent: either can reveal a real parent path.
 * @param {string} _candidate - ignored; retained for internal call compatibility.
 * @param {string} _matched - ignored; the refusal does not disclose the matching rule.
 * @returns {{code: string, message: string, nextAction: string}} the refusal.
 */
export function credentialRefusal(_candidate, _matched) {
    return {
        code: 'POLICY_DENIED',
        message: 'The requested path is inside a credential location; the dsh-ops file tools neither read nor write credentials: reads, writes, copy/move destinations, replace targets and removal are refused.',
        nextAction: 'Use a path inside the workspace. An operator who really needs this path can add it to '
            + `${DENY_ENV} (which only widens the list) or disable the fence with denyCredentialReads: false.`,
    };
}
