// One authority for "which file tools a native profile mounts resident" (F106).
//
// Two lists used to disagree: the consumer mount defaulted to inspect_local_file/glob/grep, while the
// legacy component host started its worker with the registry's derived list — which held read_files
// alone, because that was the only file capability marked resident. Neither name said which one was
// true, and the legacy host has no discovery fallback, so the two entry points produced tool sets that
// shared no resident file tool at all.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { FILE_CAPABILITIES, NATIVE_RESIDENT_FILE_TOOLS } from '../../lib/capabilities/registry.js';
import { NATIVE_RESIDENT_RAW } from '../../lib/capabilities/profiles.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name) => readFileSync(path.join(root, 'lib', name), 'utf8');
test('the derived resident list is the authority list, in the same order', () => {
    assert.deepEqual([...NATIVE_RESIDENT_FILE_TOOLS], [...NATIVE_RESIDENT_RAW]);
    assert.deepEqual([...NATIVE_RESIDENT_RAW], ['inspect_local_file', 'glob', 'grep']);
});
test('every resident name is a file capability this package publishes', () => {
    const published = new Set(FILE_CAPABILITIES.map(capability => capability.rawName));
    for (const rawName of NATIVE_RESIDENT_RAW)
        assert.ok(published.has(rawName), rawName + ' is not a published file capability');
});
test('the catalogue field agrees with the list a mount actually loads', () => {
    const resident = FILE_CAPABILITIES.filter(capability => capability.availability === 'resident').map(capability => capability.rawName).sort();
    assert.deepEqual(resident, [...NATIVE_RESIDENT_RAW].sort(), 'availability is derived, so it cannot drift again');
    assert.equal(FILE_CAPABILITIES.find(capability => capability.rawName === 'read_files').availability, 'discoverable', 'read_files is discovered, never mounted eager');
});
test('no file capability claims resident status outside the authority', () => {
    for (const capability of FILE_CAPABILITIES)
        if (capability.availability === 'resident')
            assert.ok(NATIVE_RESIDENT_RAW.includes(capability.rawName), capability.rawName + ' claims residency nobody mounts');
});
test('both entry points read one of those two names, not a private copy', () => {
    const legacy = read('legacy/host.js');
    assert.ok(legacy.includes("import { NATIVE_FILE_TOOLS as FILE_TOOLS, NATIVE_RESIDENT_FILE_TOOLS } from '../capabilities/registry.js'"), 'the legacy host mounts the derived list');
    assert.ok(legacy.includes('surface.start(NATIVE_RESIDENT_FILE_TOOLS)'), 'and starts the worker with it');
    const mount = read('consumer/mount.js');
    assert.ok(mount.includes("import { NATIVE_RESIDENT_RAW } from '../capabilities/profiles.js'"), 'the consumer mount reads the authority');
    assert.ok(mount.includes('plan.residentNames ?? NATIVE_RESIDENT_RAW'), 'and defaults to it');
    for (const file of ['consumer/options.js', 'presets/defaults.js'])
        assert.ok(read(file).includes('NATIVE_RESIDENT_RAW'), file + ' reads the authority too');
});
test('the read_files special case is gone from the catalogue', () => {
    const registry = read('capabilities/registry.js');
    assert.equal(registry.includes("rawName === 'read_files' ? 'resident'"), false, 'one name is no longer resident by hand');
    assert.ok(registry.includes("import { NATIVE_RESIDENT_RAW } from './profiles.js';"), 'the catalogue imports the authority instead');
});
