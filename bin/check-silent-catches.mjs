#!/usr/bin/env node
/** Every silent catch must say why. A catch block with neither a statement nor a note
 * hides a failure that nobody decided to hide, and this plugin has produced four such
 * failures in one week: the resident probe swallow, the prompt-section swallow, the
 * capability cache reading a missing field as false, and a timer past the 32-bit limit.
 * This check is the cheap half of the discipline: it does not judge whether swallowing
 * is right, only that the author wrote down why. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = /\.(?:mjs|cjs|js)$/u;

/** Collapse whitespace so a pinned snippet survives re-indentation. */
export function normalizeLine(text) {
    return String(text).trim().replace(/\s+/gu, ' ');
}

/** Index of the parenthesis or brace that closes the one at openIndex, or -1. */
function matchPair(text, openIndex, open, close) {
    let depth = 0;
    for (let i = openIndex; i < text.length; i += 1) {
        if (text[i] === open) depth += 1;
        else if (text[i] === close) { depth -= 1; if (depth === 0) return i; }
    }
    return -1;
}

/**
 * Find every catch whose block holds no code: the language clause and the promise method.
 * @param text - source text.
 * @param file - path recorded on each hit.
 * @returns hits with 1-based line, normalized snippet and whether a note was written.
 */
export function scanSource(text, file = '') {
    const found = [];
    const re = /\bcatch\b/gu;
    let match;
    while ((match = re.exec(text)) !== null) {
        let at = match.index + match[0].length;
        re.lastIndex = at;
        while (at < text.length && /\s/u.test(text[at])) at += 1;
        let blockAt = -1;
        if (text[at] === '{') blockAt = at;
        else if (text[at] === '(') {
            const close = matchPair(text, at, '(', ')');
            if (close < 0) continue;
            let after = close + 1;
            while (after < text.length && /\s/u.test(text[after])) after += 1;
            if (text[after] === '{') blockAt = after;
            else {
                // Promise form: .catch((error) => { ... }) - the body follows the arrow.
                const args = text.slice(at + 1, close);
                const arrow = args.lastIndexOf('=>');
                if (arrow >= 0) {
                    let cursor = at + 1 + arrow + 2;
                    while (cursor < close && /\s/u.test(text[cursor])) cursor += 1;
                    if (text[cursor] === '{') blockAt = cursor;
                }
            }
        }
        if (blockAt < 0) continue;
        const blockEnd = matchPair(text, blockAt, '{', '}');
        const body = text.slice(blockAt + 1, blockEnd);
        const code = body.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/\/\/[^\n]*/gu, '').trim();
        if (code !== '') continue;
        const line = text.slice(0, blockAt).split('\n').length;
        found.push({ file, line, snippet: normalizeLine(text.split('\n')[line - 1] ?? ''), noted: /\/\*|\/\//u.test(body) });
    }
    return found;
}
/** Scan the shipped sources (lib and bin) under one repository root. */
export function silentCatches(root) {
    const files = [];
    const walk = (dir) => {
        for (const entry of readdirSync(dir)) {
            if (entry === 'node_modules' || entry === 'dist') continue;
            const path = join(dir, entry);
            const info = statSync(path);
            if (info.isDirectory()) { walk(path); continue; }
            if (SOURCE.test(path)) files.push(path);
        }
    };
    for (const sub of ['lib', 'bin']) {
        const dir = join(root, sub);
        if (existsSync(dir)) walk(dir);
    }
    return files.map(path => ({ path, name: relative(root, path).replace(/\\/gu, '/') }))
        .flatMap(file => scanSource(readFileSync(file.path, 'utf8'), file.name));
}
/** Load the allowlist: entries whose silence is deliberate and already explained in code. */
export function loadAllowlist(file) {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (!raw || !Array.isArray(raw.entries)) throw new Error('silent-catch allowlist needs an entries array');
    for (const entry of raw.entries) {
        if (!entry || typeof entry.file !== 'string' || typeof entry.snippet !== 'string')
            throw new Error('every allowlist entry needs file and snippet');
    }
    return raw.entries.map(entry => ({ ...entry, file: entry.file.replace(/\\/gu, '/'), snippet: normalizeLine(entry.snippet) }));
}

const key = (hit) => hit.file + '\u0000' + hit.snippet;

/** Split unannotated hits into pinned and new, and name the pins that no longer occur. */
export function compare(allowlist, hits) {
    const pinned = new Map(allowlist.map(entry => [key(entry), entry]));
    const unknown = [];
    const seen = new Set();
    for (const hit of hits) {
        if (hit.noted) continue;
        const id = key(hit);
        seen.add(id);
        if (!pinned.has(id)) unknown.push(hit);
    }
    const stale = allowlist.filter(entry => !seen.has(key(entry)));
    return { unknown, stale, known: hits.filter(hit => !hit.noted && pinned.has(key(hit))) };
}

function main(argv) {
    const root = argv.root ?? join(here, '..');
    const allowlistFile = argv.allowlist ?? join(here, 'silent-catch-allowlist.json');
    let allowlist;
    try {
        allowlist = loadAllowlist(allowlistFile);
    }
    catch (error) {
        process.stderr.write('silent-catch allowlist is unusable: ' + String(error && error.message ? error.message : error) + '\n');
        return 2;
    }
    const hits = silentCatches(root);
    const { unknown, stale, known } = compare(allowlist, hits);
    if (unknown.length === 0 && stale.length === 0) {
        if (!argv.quiet)
            process.stdout.write('Silent catches: ' + hits.filter(hit => !hit.noted).length + ' unannotated, all pinned (' + known.length + ')\n');
        return 0;
    }
    for (const hit of unknown)
        process.stdout.write('new silent catch without a note: ' + hit.file + ':' + hit.line + '  ' + hit.snippet + '\n');
    for (const entry of stale)
        process.stdout.write('pinned silent catch no longer occurs: ' + entry.file + '  ' + entry.snippet + '\n');
    process.stdout.write('Silent catches: ' + unknown.length + ' new, ' + stale.length + ' stale, ' + known.length + ' pinned\n');
    return 1;
}

function parseArgs(list) {
    const args = {};
    for (let i = 0; i < list.length; i += 1) {
        const arg = list[i];
        if (arg === '--root' || arg === '--allowlist') {
            const value = list[i + 1];
            if (value === undefined || value.startsWith('--')) throw new Error(arg + ' needs a value');
            args[arg.slice(2)] = value;
            i += 1;
        }
        else if (arg === '--quiet') args.quiet = true;
        else if (arg === '--help') { args.help = true; }
        else throw new Error('unknown argument: ' + arg);
    }
    return args;
}

/** True when this file is the process entry point, false when a test imports it. */
function invokedDirectly() {
    if (!process.argv[1]) return false;
    try {
        return resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
    }
    catch {
        return false;
    }
}

if (invokedDirectly()) {
    let args;
    try {
        args = parseArgs(process.argv.slice(2));
    }
    catch (error) {
        process.stderr.write(String(error.message) + '\n');
        process.exit(2);
    }
    if (args.help) {
        process.stdout.write('usage: node bin/check-silent-catches.mjs [--root <dir>] [--allowlist <file>] [--quiet]\n');
        process.exit(0);
    }
    process.exit(main(args));
}