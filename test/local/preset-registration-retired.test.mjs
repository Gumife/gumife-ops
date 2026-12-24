/**
 * The ops-ptc preset registration is retired, and flipping that switch is not a one-line change.
 *
 * `lib/presets/ops-ptc/register.js` ends in `forceDefault`, which trusts `registry.register()` and
 * never re-reads the host. A definition that registers and then fails to mount would therefore
 * become the default of every new session. Re-enabling owes a mount diagnosis first (upstream
 * deep-ptc reads `compositionInventory().broken` and treats a row still `waiting for <services>`
 * as pending, not failed). This test fails the day someone flips the flag without that work, which
 * is the only way the requirement stops living in a comment.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { REGISTER_RETIRED_PRESETS } from '../../lib/local/profile.js';

test('the retired preset registration stays retired until a mount diagnosis exists', () => {
    assert.equal(REGISTER_RETIRED_PRESETS, false,
        'Re-enabling ops-ptc registration needs a mount diagnosis first: `forceDefault` trusts '
        + 'registry.register() and never re-reads the host, so a definition that registers but fails '
        + 'to mount becomes the default of every new session. Read docs/presets.md, "Before '
        + 're-enabling", then replace this test with one that proves the diagnosis runs.');
});
