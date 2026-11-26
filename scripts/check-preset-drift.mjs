#!/usr/bin/env node
/**
 * Fail loudly when the derived preset no longer matches the installed host.
 * Exit 0 on a match or when no host bundle is present (a plain checkout, CI),
 * exit 1 on drift, exit 2 when the host file exists but the preset records nothing.
 * Usage: node scripts/check-preset-drift.mjs [--root <node_modules dir>] [--quiet]
 */
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDrift, hostPresetPath, hostRoot, readHostPreset } from '../lib/presets/preset-sync.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const packages = rootFlag >= 0 ? argv[rootFlag + 1] : hostRoot();
const quiet = argv.includes('--quiet');
const presetPath = join(root, 'presets/ops-ptc.patch.yml');

let presetText = '';
try {
    presetText = await readFile(presetPath, 'utf8');
}
catch (error) {
    console.error('preset missing:', presetPath);
    process.exit(1);
}
const host = await readHostPreset(packages);
const verdict = checkDrift(presetText, host === null ? null : host.sha);

if (verdict.status === 'match') {
    if (!quiet)
        console.log('preset in sync with', hostPresetPath(packages));
    process.exit(0);
}
if (verdict.status === 'missing') {
    if (!quiet)
        console.log('no host preset at', hostPresetPath(packages), '- drift check skipped');
    process.exit(0);
}
if (verdict.status === 'unrecorded') {
    console.error('the preset records no source sha256; run npm run preset:sync');
    process.exit(2);
}
console.error('preset drift detected');
console.error('  recorded', verdict.recorded);
console.error('  host    ', verdict.live);
console.error('run: npm run preset:sync (then review git diff presets/)');
process.exit(1);
