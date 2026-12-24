/** Runtime half of the DSH product adapter. Optional host services stay optional. */
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { realpathSync } from 'node:fs';
import { dshHome } from '../../paths.js';
/** Chosen once: the running host's module tree does not change inside one process. */
let messageSource;
/** Resolve a DSH message constructor only when an admitted message is created. */
export async function loadUserMessage() {
    if (messageSource === undefined) {
        let bare;
        try {
            bare = import.meta.resolve('@deepseek-ai/dsh-llm');
        }
        catch {
            bare = undefined;
        }
        const source = chooseModuleSource(bare, hostModuleUrl('@deepseek-ai/dsh-llm'), profileModuleUrl('@deepseek-ai/dsh-llm'));
        if (source === undefined)
            throw new Error('The host provides no @deepseek-ai/dsh-llm to load');
        messageSource = source;
    }
    return (await import(messageSource)).createUserMessage;
}
export function service(ctx, name) {
    try {
        const value = ctx.get(name);
        return value === undefined || value === null ? undefined : value;
    }
    catch {
        return undefined;
    }
}
/** Whether two file URLs name the same module on disk, whatever their spelling. */
export function sameModule(a, b) {
    if (a === undefined || b === undefined)
        return false;
    if (a === b)
        return true;
    try {
        return realpathSync.native(fileURLToPath(a)) === realpathSync.native(fileURLToPath(b));
    }
    catch {
        return false;
    }
}
/** This package's own install root: a copy resolved inside it is never the running host's. */
const packageRoot = new URL('../../../', import.meta.url).href;
/** The module the running host was started from, when argv names one (not a single executable). */
export function hostEntry() {
    const entry = process.argv[1];
    return entry !== undefined && path.isAbsolute(entry) ? entry : undefined;
}
/** The copy resolved from the host's own entry: the module tree the running process actually uses. */
function hostModuleUrl(name) {
    const entry = hostEntry();
    if (entry === undefined)
        return undefined;
    // The published entry is a symlink, so a require anchored on the link walks the link's own
    // directory tree. Only when that misses do we re-anchor on the real path; trying the plain
    // entry first keeps the resolution this host already uses unchanged.
    for (const anchor of [entry, hostEntryAnchor(entry)]) {
        if (anchor === undefined)
            continue;
        try {
            return pathToFileURL(createRequire(anchor).resolve(name)).href;
        }
        catch { /* the next anchor may still find the host copy */ }
    }
    return undefined;
}
/** The copy resolved from the profile layer, for hosts that only expose it there. */
function profileModuleUrl(name) {
    try {
        return pathToFileURL(createRequire(path.join(profileLayer(), 'package.json')).resolve(name)).href;
    }
    catch {
        return undefined;
    }
}
/** The copy resolved from the host's own entry, for the scope package. */
function hostScopesUrl() {
    return hostModuleUrl('@deepseek-ai/dsh-scope');
}
/** The copy resolved from the profile layer, for the scope package. */
function profileScopesUrl() {
    return profileModuleUrl('@deepseek-ai/dsh-scope');
}
/** The profile tree this process serves; a copy resolved there may be another bundle's hoist. */
export function profileLayer() {
    return path.join(dshHome(), 'profiles');
}
/**
 * The running host entry through its real path, for a module-resolution anchor.
 *
 * A published bin is a symlink (`bin/dsh` → `lib/bin.js`), and a require
 * anchored on the link resolves from the `bin` directory instead of the host
 * package's module tree. Resolving the link first points the anchor at the host
 * copy every other module in this process uses.
 * @param entry - the entry path; defaults to {@link hostEntry}.
 * @returns the canonical absolute entry, or undefined when there is none.
 */
export function hostEntryAnchor(entry = hostEntry()) {
    if (entry === undefined)
        return undefined;
    try {
        return realpathSync.native(entry);
    }
    catch {
        return undefined;
    }
}
/** Whether one URL sits inside this package's checkout or the profile tree that loads it. */
function untrustedSource(url) {
    return url.startsWith(packageRoot) || url.startsWith(`${pathToFileURL(profileLayer()).href}/`);
}
/**
 * Pick which `@deepseek-ai/dsh-scope` copy to load.
 *
 * The package tags a context with `Symbol('dsh.scope')` and keeps ancestry in a
 * module-private `WeakMap`, so a second copy reads neither: `scopeOf` returns
 * `undefined`, every ancestor lookup collapses to the key itself, and session
 * publication fails its scope check. Two copies can shadow the host's when the
 * resolution starts inside a tree that installs its own: a `link:`ed checkout
 * resolves the copy inside that checkout, and a profile install can resolve a
 * copy another bundle hoisted into the profile tree ahead of the host's
 * interception layer. Only those two positions are re-pointed at the host's
 * copy; every other resolution already is the host's. Re-pointing uses the
 * bare URL when both names already agree on the file, so a spelling difference
 * cannot load it twice.
 * @param bare - URL the bare specifier resolves to from this package.
 * @param host - URL the running host entry resolves to, when it resolves one.
 * @param profile - URL the profile layer resolves to, when it resolves one.
 * @returns the URL to import, or `undefined` when no copy can be resolved.
 */
function chooseModuleSource(bare, host, profile) {
    if (bare === undefined)
        return host ?? profile;
    if (!untrustedSource(bare))
        return bare;
    if (host === undefined)
        return profile ?? bare;
    return sameModule(bare, host) ? bare : host;
}
/** Pick which `@deepseek-ai/dsh-scope` copy to load; see {@link chooseModuleSource}. */
function chooseScopeSource(bare, host, profile) {
    return chooseModuleSource(bare, host, profile);
}
/** Chosen once: the running host's module tree does not change inside one process. */
let scopeSource;
/** Load the scope helpers from the copy the running host uses, not a second copy. */
export async function loadScopes() {
    if (scopeSource === undefined) {
        let bare;
        try {
            bare = import.meta.resolve('@deepseek-ai/dsh-scope');
        }
        catch {
            bare = undefined;
        }
        const source = chooseScopeSource(bare, hostScopesUrl(), profileScopesUrl());
        if (source === undefined)
            throw new Error('The host provides no @deepseek-ai/dsh-scope to load');
        scopeSource = source;
    }
    return import(scopeSource);
}
