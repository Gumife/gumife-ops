#!/usr/bin/env node
/**
 * Regenerate `presets/ops-ptc.patch.yml` from the installed host preset.
 *
 * Exit 2 when the host source cannot be found: a packaged DSH keeps it inside
 * `resources/app.asar`, which this checkout cannot read, so the run needs `--root` (an unpacked
 * `node_modules`) or `DSH_HOST_PACKAGES_DIR`.
 * Usage: node scripts/sync-preset-ops-ptc.mjs [--root <node_modules dir>]
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncPreset, hostPresetPath, hostRoot, hostRootInstruction } from '../lib/presets/preset-sync.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const explicit = rootFlag >= 0 ? argv[rootFlag + 1] : undefined;

if (rootFlag >= 0 && (explicit === undefined || explicit.startsWith('--'))) {
    console.error('--root needs the directory that holds the host packages');
    process.exit(2);
}
const packages = explicit === undefined ? hostRoot() : resolve(explicit);
if (packages === undefined) {
    console.error('preset sync cannot run: ' + hostRootInstruction());
    process.exit(2);
}

const result = await syncPreset({
    root: packages,
    presetPath: join(root, 'presets/ops-ptc.patch.yml'),
    compatibilityPath: join(root, 'presets/ops-ptc.compatibility.json'),
});
console.log('source', hostPresetPath(packages));
console.log('sha256', result.sha, 'upstream', result.version ?? 'unknown');
console.log('wrote', result.presetPath);
console.log('wrote', result.compatibilityPath);
