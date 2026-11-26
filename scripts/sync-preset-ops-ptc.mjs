#!/usr/bin/env node
/**
 * Regenerate `presets/ops-ptc.patch.yml` from the installed host preset.
 * Usage: node scripts/sync-preset-ops-ptc.mjs [--root <node_modules dir>]
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncPreset, hostPresetPath, hostRoot } from '../lib/presets/preset-sync.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const packages = rootFlag >= 0 ? argv[rootFlag + 1] : hostRoot();

const result = await syncPreset({
    root: packages,
    presetPath: join(root, 'presets/ops-ptc.patch.yml'),
    compatibilityPath: join(root, 'presets/ops-ptc.compatibility.json'),
});
console.log('source', hostPresetPath(packages));
console.log('sha256', result.sha, 'upstream', result.version ?? 'unknown');
console.log('wrote', result.presetPath);
console.log('wrote', result.compatibilityPath);
