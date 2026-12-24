#!/usr/bin/env node
/**
 * Fail loudly when the derived preset no longer matches the installed host.
 *
 * Exit 0 on a match; exit 1 on drift; exit 2 when the host source cannot be found on this machine,
 * when the preset records nothing, or when --root is malformed. `--allow-missing` restores the old
 * "drift check skipped, exit 0" behaviour for CI images that legitimately have no host on disk: a
 * check that silently passes when it cannot check is the bug this script used to have.
 * Usage: node scripts/check-preset-drift.mjs [--root <node_modules dir>] [--allow-missing] [--quiet]
 */
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDrift, derivedDrift, hostPresetPath, hostRoot, hostRootInstruction, readHostPreset, readHostVersion } from '../lib/presets/preset-sync.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const explicit = rootFlag >= 0 ? argv[rootFlag + 1] : undefined;
const quiet = argv.includes('--quiet');
const allowMissing = argv.includes('--allow-missing');
const presetPath = join(root, 'presets/ops-ptc.patch.yml');

if (rootFlag >= 0 && (explicit === undefined || explicit.startsWith('--'))) {
    console.error('--root needs the directory that holds the host packages');
    process.exit(2);
}
const packages = explicit === undefined ? hostRoot() : resolve(explicit);

if (packages === undefined) {
    if (allowMissing) {
        if (!quiet)
            console.log('no host preset source on this machine - drift check skipped (--allow-missing)');
        process.exit(0);
    }
    console.error('preset drift cannot be checked: ' + hostRootInstruction());
    process.exit(2);
}

let presetText = '';
try {
    presetText = await readFile(presetPath, 'utf8');
}
catch (error) {
    console.error('preset missing:', presetPath);
    process.exit(1);
}
const host = await readHostPreset(packages);
const verdict = host === null
    ? checkDrift(presetText, null)
    : derivedDrift(presetText, host.text, await readHostVersion(packages));

if (verdict.status === 'match') {
    if (!quiet)
        console.log('preset in sync with', hostPresetPath(packages));
    process.exit(0);
}
if (verdict.status === 'missing') {
    if (allowMissing) {
        if (!quiet)
            console.log('no host preset at', hostPresetPath(packages), '- drift check skipped (--allow-missing)');
        process.exit(0);
    }
    console.error('the host preset is not at ' + hostPresetPath(packages) + '; ' + hostRootInstruction());
    process.exit(2);
}
if (verdict.status === 'unrecorded') {
    console.error('the preset records no source sha256; run npm run preset:sync');
    process.exit(2);
}
if (verdict.status === 'stale-version') {
    console.error('the preset body is current but records upstream version ' + verdict.recordedVersion
        + '; the host now reports ' + String(verdict.upstreamVersion ?? 'unknown'));
    console.error('run: npm run preset:sync (then review git diff presets/)');
    process.exit(1);
}
if (verdict.status === 'local-edit') {
    console.error('the derived preset was edited by hand; its header still records the installed source');
    console.error('run: npm run preset:sync (then review git diff presets/)');
    process.exit(1);
}
console.error('preset drift detected');
console.error('  recorded', verdict.recorded);
console.error('  host    ', verdict.live);
console.error('run: npm run preset:sync (then review git diff presets/)');
process.exit(1);
