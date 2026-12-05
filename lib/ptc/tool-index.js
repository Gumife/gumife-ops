import fs from 'node:fs';
import path from 'node:path';
import { capability, FILE_TOOLS, PTC_TOOLS } from '../capabilities/registry.js';
import { dshHome, PACKAGE_ROOT } from '../paths.js';

/**
 * The JSON tool directory a `ops-ptc` row may publish instead of per-tool schemas.
 *
 * Two trust domains share one shape. Entries tagged `ops` ship with this package;
 * entries tagged `user` were read from a file under the DSH home. Only `ops`
 * entries may reach a system prompt: a user file holds data that anything able to
 * write the DSH home can influence, so it stays a searchable, selectable
 * directory and never becomes instruction text.
 */
const MAX_FILE_BYTES = 256 * 1024;
const MAX_ENTRIES = 256;
const EXECUTORS = new Set([...FILE_TOOLS, ...PTC_TOOLS]);

/** The one id grammar: the parser, `id:` lookups and `ops_tool_info` share it. */
export const INDEXED_TOOL_ID = /^[a-z][a-z0-9._-]{0,63}$/u;
/** Narrow an unknown value to an id this catalog and its lookups both accept. */
export function isIndexedToolId(value) {
    return typeof value === 'string' && INDEXED_TOOL_ID.test(value);
}

/**
 * Characters a catalog name or description may never contain.
 *
 * Cc covers C0/C1 controls (including NEL), Cf covers format characters
 * (zero-width joiners, bidi overrides, BOM), and Zl/Zp cover the two line and
 * paragraph separators. All of them would let one description render an extra
 * `- id: name — description` line and forge directory structure that reads as
 * authoritative. Letters, digits, punctuation and symbols stay allowed, so CJK
 * and emoji-bearing user text still parses.
 */
const NON_PRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
/** One bounded single-line printable value: no padding, no control or format letter. */
function printable(value, max) {
    return typeof value === 'string' && value.trim() === value && value.length >= 1
        && value.length <= max && !NON_PRINTABLE.test(value);
}

/**
 * Parse one catalog document.
 * @param value - the parsed JSON document.
 * @param label - the document's name in every error (bundled or user file).
 * @param origin - the trust domain stamped onto every entry.
 * @returns the validated entries, in document order.
 */
export function parseToolIndex(value, label, origin = 'ops') {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error(label + ' must contain a JSON object');
    const raw = value;
    if (raw.version !== 1 || !Array.isArray(raw.tools))
        throw new Error(label + ' must use version 1 and a tools array');
    if (raw.tools.length > MAX_ENTRIES)
        throw new Error(label + ' exceeds the 256-entry limit');
    const ids = new Set();
    return raw.tools.map((item, index) => {
        if (!item || typeof item !== 'object' || Array.isArray(item))
            throw new Error(label + ' tools[' + index + '] must be an object');
        const entry = item;
        const { id, name, description, executor } = entry;
        if (Object.keys(entry).some(key => !['id', 'name', 'description', 'executor'].includes(key)))
            throw new Error(label + ' tools[' + index + '] has unknown fields');
        if (!isIndexedToolId(id))
            throw new Error(label + ' tools[' + index + '].id is invalid');
        if (ids.has(id))
            throw new Error(label + ' contains duplicate id ' + id);
        if (!printable(name, 80))
            throw new Error(label + ' tools[' + index + '].name must be one line of printable text');
        if (!printable(description, 96))
            throw new Error(label + ' tools[' + index + '].description must be one line of printable text');
        if (typeof executor !== 'string' || !EXECUTORS.has(executor) || !capability(executor))
            throw new Error(label + ' tools[' + index + '].executor is not a built-in OPS executor');
        ids.add(id);
        return { id, name, description, executor, source: origin };
    });
}

function readJson(file, label) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
    catch (error) {
        throw new Error(label + ' is not valid JSON: ' + (error instanceof Error ? error.message : String(error)));
    }
}

function readIndex(file, label, origin, root) {
    const link = fs.lstatSync(file);
    if (link.isSymbolicLink())
        throw new Error(label + ' must not be a symbolic link');
    if (!link.isFile() || link.size > MAX_FILE_BYTES)
        throw new Error(label + ' must be a regular JSON file no larger than 256 KiB');
    const realFile = fs.realpathSync.native(file);
    if (root !== undefined) {
        const realRoot = fs.realpathSync.native(root);
        if (realFile !== realRoot && !realFile.startsWith(realRoot + path.sep))
            throw new Error(label + ' must resolve within the DSH home');
    }
    return parseToolIndex(readJson(file, label), label, origin);
}

/**
 * Load the bundled catalog, optionally followed by a user catalog.
 *
 * A broken package is never softened: the bundled read sits outside the guard.
 * Only the user document may degrade, and only when the caller supplied a channel
 * to report why — it knows whether losing the operator's extra entries is worse
 * than losing the whole directory.
 * @param config - the optional user file and the error channel.
 * @returns the entries and how many documents contributed them.
 */
export function loadToolIndex(config = {}) {
    const bundledPath = path.join(PACKAGE_ROOT, 'catalogs', 'ops-tools.json');
    const bundled = readIndex(bundledPath, 'OPS bundled index', 'ops');
    if (!config.userFile)
        return { entries: bundled, sourceCount: 1 };
    try {
        const home = dshHome();
        const userPath = path.resolve(home, config.userFile);
        if (userPath !== home && !userPath.startsWith(home + path.sep))
            throw new Error('user tool index path must stay under the DSH home');
        const user = readIndex(userPath, 'user tool index', 'user', home);
        const ids = new Set(bundled.map(entry => entry.id));
        for (const entry of user) if (ids.has(entry.id))
            throw new Error('user tool index cannot shadow OPS entry id ' + entry.id);
        return { entries: [...bundled, ...user], sourceCount: 2 };
    }
    catch (error) {
        if (!config.onUserError)
            throw error;
        config.onUserError(error instanceof Error ? error.message : String(error));
        return { entries: bundled, sourceCount: 1 };
    }
}

/**
 * Rank catalog entries against a query.
 * @param index - the entries to search.
 * @param query - whitespace-separated terms, matched as substrings of the entry text.
 * @param limit - the caller's page size; clamped to 1..16.
 * @returns the best matches, ties broken by id.
 */
export function searchToolIndex(index, query, limit = 8) {
    const terms = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length)
        return [];
    const ranked = index.entries.map(entry => {
        const text = (entry.id + ' ' + entry.name + ' ' + entry.description + ' ' + entry.executor).toLocaleLowerCase();
        return { entry, score: terms.reduce((score, term) => score + (text.includes(term) ? 1 : 0), 0) };
    }).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
    return ranked.slice(0, Math.max(1, Math.min(limit, 16))).map(item => item.entry);
}
