import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, legacyShellNotice, name as shellRowName } from '../../lib/components/shell/index.js';
import { retired } from '../../lib/settings/legacy.js';

// F467 settled the `file` row: it says what it mounts only under the escape hatch. The `shell`
// row had the same silence and the same smaller toolset, so it gets the same sentence, pinned
// the same way.

test('the shell row is the row an old profile still names', () => {
    assert.equal(shellRowName, 'dsh-ops-bash & host PowerShell');
});

test('the notice appears only under the verification escape hatch', () => {
    assert.equal(legacyShellNotice({}), undefined);
    assert.equal(legacyShellNotice({ DSH_OPS_LEGACY_ROWS: '0' }), undefined);
    const notice = legacyShellNotice({ DSH_OPS_LEGACY_ROWS: '1' });
    assert.match(notice, /Bash tool/u);
    assert.match(notice, /merged dsh-ops row adds discovery, PTC/u);
});

test('a row mounted against the merged bundle logs the refusal and stops', () => {
    const warnings = [];
    const ctx = { logger: { warn: (message) => warnings.push(message) } };
    apply(ctx, {});
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /"shell" row is retired|shell.*retired/u);
});

test('the escape hatch reaches the mount instead of the refusal', () => {
    const saved = process.env.DSH_OPS_LEGACY_ROWS;
    process.env.DSH_OPS_LEGACY_ROWS = '1';
    const warnings = [];
    const ctx = { logger: { warn: (message) => warnings.push(message) } };
    try {
        // applyComponent needs a real host context; a throw from the mount proves the refusal
        // did not short-circuit, and the notice is the last thing before it.
        assert.throws(() => apply(ctx, {}));
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /the legacy "shell" row mounts the Bash tool/u);
    }
    finally {
        if (saved === undefined)
            delete process.env.DSH_OPS_LEGACY_ROWS;
        else
            process.env.DSH_OPS_LEGACY_ROWS = saved;
    }
});

test('the refusal and the notice are separate sentences', () => {
    const warnings = [];
    const ctx = { logger: { warn: (message) => warnings.push(message) } };
    apply(ctx, {});
    assert.notEqual(warnings[0], legacyShellNotice({ DSH_OPS_LEGACY_ROWS: '1' }));
});
