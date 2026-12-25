/** Fetch the pinned Niubash distribution once, into the location resolution already prefers. */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dshHome } from '../paths.js';
import { NIUBASH_HOME_PATH, NIUBASH_PACKAGE_PATH } from '../cli/niubash-payload.js';
import { readTarGz } from './tar-read.js';

const errorText = (error) => (error instanceof Error ? error.message : String(error));

/** Where a downloaded payload lives: the candidate resolution tries first. */
export function provisionedNiubashRoot(env = process.env) {
    return path.join(dshHome(env), NIUBASH_HOME_PATH);
}

function manifestOf(bundleRoot) {
    const file = path.join(bundleRoot, NIUBASH_PACKAGE_PATH, 'provenance.json');
    let raw;
    try {
        raw = JSON.parse(readFileSync(file, 'utf8'));
    }
    catch (error) {
        throw new Error('no payload manifest at ' + file + ': ' + errorText(error));
    }
    if (typeof raw.url !== 'string' || typeof raw.archiveSha256 !== 'string')
        throw new Error('payload manifest needs url and archiveSha256: ' + file);
    return raw;
}

/** One shared leading directory the archive may wrap its files in. */
function archivePrefix(entries) {
    const names = entries.map((entry) => entry.path);
    const first = names[0]?.split('/')[0];
    if (first === undefined || first === '')
        return '';
    return names.every((name) => name.startsWith(first + '/')) ? first + '/' : '';
}

function unpack(staging, entries) {
    const prefix = archivePrefix(entries);
    const links = [];
    for (const entry of entries) {
        const relative = entry.path.slice(prefix.length);
        if (relative === '')
            continue;
        const target = path.join(staging, relative);
        if (entry.kind === 'dir')
            mkdirSync(target, { recursive: true });
        else if (entry.kind === 'file') {
            mkdirSync(path.dirname(target), { recursive: true });
            writeFileSync(target, entry.body, { mode: entry.mode });
        }
        else if (entry.kind === 'link')
            links.push({ target, from: path.join(staging, entry.target.slice(prefix.length)) });
        else if (entry.kind === 'symlink')
            links.push({ target, from: entry.target });
    }
    for (const link of links) {
        if (!existsSync(link.from))
            throw new Error('archive links to a missing entry: ' + link.from);
        mkdirSync(path.dirname(link.target), { recursive: true });
        linkSync(link.from, link.target);
    }
}

/**
 * Install the pinned payload if it is not already there.
 * A digest mismatch or an unreachable source installs nothing and says what to do instead.
 */
export async function ensureNiubashPayload({ bundleRoot, env = process.env, fetchImpl = fetch } = {}) {
    const root = provisionedNiubashRoot(env);
    if (existsSync(path.join(root, 'niu.exe')))
        return { ok: true, root, reused: true };
    let manifest;
    try {
        manifest = manifestOf(bundleRoot);
    }
    catch (error) {
        return { ok: false, root, error: errorText(error) };
    }
    let bytes;
    try {
        const response = await fetchImpl(manifest.url);
        if (!response.ok)
            return { ok: false, root, error: 'download failed: HTTP ' + String(response.status) + ' from ' + manifest.url };
        bytes = Buffer.from(await response.arrayBuffer());
    }
    catch (error) {
        return { ok: false, root, error: 'download failed: ' + errorText(error) + '. Fetch ' + manifest.url + ' by hand and unpack it into ' + root };
    }
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (digest !== manifest.archiveSha256)
        return { ok: false, root, error: 'archive digest ' + digest + ' does not match ' + manifest.archiveSha256 + '; nothing was installed' };
    const staging = root + '.partial-' + randomUUID();
    try {
        mkdirSync(staging, { recursive: true });
        unpack(staging, readTarGz(bytes));
        if (!existsSync(path.join(staging, 'niu.exe')))
            throw new Error('archive has no niu.exe at its root');
        mkdirSync(path.dirname(root), { recursive: true });
        rmSync(root, { recursive: true, force: true });
        renameSync(staging, root);
        return { ok: true, root, reused: false, bytes: bytes.length };
    }
    catch (error) {
        rmSync(staging, { recursive: true, force: true });
        return { ok: false, root, error: errorText(error) };
    }
}