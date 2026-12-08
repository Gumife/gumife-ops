import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, legacyFileNotice } from '../../lib/components/file/index.js';
import { NATIVE_RESIDENT_FILE_TOOLS } from '../../lib/capabilities/registry.js';

// F467 settlement: a saved `dsh-ops-file` row is retired by the shipped merged bundle, and in
// the verification escape hatch it mounts the resident three rather than the whole file toolset.
// Both halves are pinned here so a later refactor cannot change the answer quietly.

test('the legacy file row mounts exactly the resident three', () => {
    assert.deepEqual([...NATIVE_RESIDENT_FILE_TOOLS], ['inspect_local_file', 'glob', 'grep']);
});

test('the notice appears only under the verification escape hatch', () => {
    assert.equal(legacyFileNotice({}), undefined);
    assert.equal(legacyFileNotice({ DSH_OPS_LEGACY_ROWS: '0' }), undefined);
    const notice = legacyFileNotice({ DSH_OPS_LEGACY_ROWS: '1' });
    assert.match(notice, /inspect_local_file, glob and grep/u);
    assert.match(notice, /merged dsh-ops row adds discovery, PTC/u);
});

test('a row mounted against the merged bundle logs the refusal and stops', () => {
    const warnings = [];
    const ctx = { logger: { warn: (message) => warnings.push(message) } };
    // No throw is the assertion: a live row would call applyComponent with this stub context.
    apply(ctx, {});
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /"file" row is retired/u);
});

test('the escape hatch reaches the mount instead of the refusal', () => {
    const saved = process.env.DSH_OPS_LEGACY_ROWS;
    process.env.DSH_OPS_LEGACY_ROWS = '1';
    const warnings = [];
    const ctx = { logger: { warn: (message) => warnings.push(message) } };
    try {
        // applyComponent needs a real host context; the notice is the last thing before it, so
        // a throw from the mount is proof the refusal did not short-circuit.
        assert.throws(() => apply(ctx, {}));
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /mounts inspect_local_file, glob and grep only/u);
    }
    finally {
        if (saved === undefined)
            delete process.env.DSH_OPS_LEGACY_ROWS;
        else
            process.env.DSH_OPS_LEGACY_ROWS = saved;
    }
});
