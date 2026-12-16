/** Cached answer to "does this worker binary speak the frame protocol?"
 *
 * The probe is a real spawn (about 450 ms). Its answer only changes when the binary
 * changes, but the in-memory pool dies with the host, so every restart paid for it again.
 * The verdict is keyed by the binary's sha256: a replaced binary is probed again and
 * nothing else is.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { dshHome } from '../paths.js';

const MAX_ENTRIES = 8;

const stateDirectory = (env) => join(dshHome(env), 'dsh-ops');

/** A test process must not read or write the operator's real state directory. */
function inTestProcess(env, argv1) {
    if (typeof env.NODE_TEST_CONTEXT === 'string' && env.NODE_TEST_CONTEXT !== '')
        return true;
    const entry = argv1 === undefined ? process.argv[1] : argv1;
    return typeof entry === 'string' && /\.test\.(mjs|cjs|js|ts)$/.test(entry);
}

/** Where the verdicts live; undefined means "no cache", which is the off switch. */
export function cacheFile(env = process.env, argv1) {
    const explicit = env.DSH_OPS_CAPABILITY_CACHE;
    if (explicit === 'off')
        return undefined;
    if (typeof explicit === 'string' && explicit !== '')
        return explicit;
    if (inTestProcess(env, argv1))
        return undefined;
    return join(stateDirectory(env), 'capabilities.json');
}

/** Content hash, so an in-place upgrade is seen even when size and mtime collide. */
export function binaryFingerprint(binary) {
    try {
        return createHash('sha256').update(readFileSync(binary)).digest('hex');
    }
    catch {
        return undefined;
    }
}

function readAll(file) {
    try {
        const parsed = JSON.parse(readFileSync(file, 'utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
            return {};
        return parsed;
    }
    catch {
        // A missing or damaged cache is simply an empty one.
        return {};
    }
}

/** undefined = never asked; { serve } = a recorded answer for this exact binary. */
export function readCapability({ binary, env = process.env, fingerprint, argv1 }) {
    const file = cacheFile(env, argv1);
    if (file === undefined)
        return undefined;
    const print = fingerprint ?? binaryFingerprint(binary);
    if (print === undefined)
        return undefined;
    const entry = readAll(file)[print];
    if (entry === undefined || typeof entry !== 'object' || entry === null)
        return undefined;
    // A missing field is not a "no": entries written before the bash channel existed
    // must be re-asked, or the command path stays one-shot for the life of that binary.
    return { serve: entry.serve === true, bash: entry.bash === true ? true : entry.bash === false ? false : undefined };
}

/** What a recorded answer settles, per channel: a hit, a real miss, or never asked. */
export function capabilityVerdict(cached, needed) {
    if (cached === undefined)
        return 'miss';
    const value = cached[needed];
    if (value === true)
        return 'hit';
    // An answer recorded before this channel existed says nothing about it.
    return value === false ? 'miss' : 'unknown';
}
/** Best effort: a cache that cannot be written must never fail the call it annotates. */
export function writeCapability({ binary, serve, bash, env = process.env, fingerprint, argv1 }) {
    const file = cacheFile(env, argv1);
    if (file === undefined)
        return false;
    const print = fingerprint ?? binaryFingerprint(binary);
    if (print === undefined)
        return false;
    const all = readAll(file);
    // Insertion order decides the cap, not the clock: two writes inside one millisecond tie on
    // `at`, and a tie used to be able to evict the entry that had just been written.
    delete all[print];
    // "Never asked" must stay distinguishable from "asked and answered no": defaulting the
    // shell channel to false here would re-create, on the write side, the bug the read side
    // was fixed for (a missing field turned into a permanent "off").
    const record = { serve: serve === true, at: new Date().toISOString() };
    if (bash === true || bash === false)
        record.bash = bash;
    all[print] = record;
    const kept = Object.entries(all).slice(-MAX_ENTRIES);
    try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(Object.fromEntries(kept), null, 2) + '\n');
        return true;
    }
    catch {
        return false;
    }
}
