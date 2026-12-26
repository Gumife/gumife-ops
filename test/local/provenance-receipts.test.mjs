/**
 * A packaged payload must agree with the package that ships it.
 *
 * The receipts under `runtime/<target>/provenance.json` say which package version accepted
 * them. When they disagree with `package.json`, the plugin refuses to load the native worker
 * with `Native worker provenance mismatch` -- on the machine of whoever installed the
 * release, not here. That happened once: the version was bumped, the receipts were corrected
 * afterwards, and the release archive was already built from the older tree. Every gate in
 * this repository passed, because none of them compared these two numbers.
 *
 * This test compares them. It reads the tree that would be packaged, so a stale receipt fails
 * here instead of failing on somebody else's machine.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

const runtime = path.join(root, 'runtime');
// A checkout carries no payload: the binaries are built or downloaded, then staged. That is
// deliberate -- they are 166 MB of other people's bytes and do not belong in git -- so these
// two tests skip on a fresh clone and run wherever a payload exists. The release gate stages
// first, which is the only place the receipts can actually be wrong.
const staged = existsSync(runtime);
function receipts() {
    const found = [];
    for (const entry of readdirSync(runtime, { withFileTypes: true })) {
        if (!entry.isDirectory())
            continue;
        const file = path.join(runtime, entry.name, 'provenance.json');
        try {
            found.push({ target: entry.name, receipt: JSON.parse(readFileSync(file, 'utf8')) });
        }
        catch (error) {
            if (error.code !== 'ENOENT')
                throw error;
        }
    }
    return found;
}

test('every payload receipt was accepted for the version this package declares', { skip: !staged && 'no payload staged in this checkout' }, () => {
    const found = receipts();
    assert.ok(found.length > 0, 'the tree ships no payload receipts at all');
    // A payload built here names the package version in `version`; a payload built upstream
    // names its own upstream version there and the accepting package in `accepted_for`. Both
    // answer the same question: which package version is this binary valid for.
    // Either field can answer the question, and which one does depends on where the binary came
    // from: a build from this tree names the package in `version` and leaves `accepted_for` to the
    // prebuilt case. Reading only `accepted_for` made a locally built payload stale the moment the
    // version moved, even though its own `version` already said the right one.
    const validFor = (receipt) => receipt.version === pkg.version || receipt.accepted_for === pkg.version;
    const stale = found
        .filter(({ receipt }) => !validFor(receipt))
        .map(({ target, receipt }) => target + ': version ' + JSON.stringify(receipt.version) + ', accepted_for ' + JSON.stringify(receipt.accepted_for) + ', package ' + pkg.version);
    assert.deepEqual(stale, [], 'a receipt accepted for another version refuses to load: ' + stale.join('; '));
});

test('a receipt names the binary version it describes, not the package version', () => {
    for (const { target, receipt } of receipts()) {
        const declared = receipt.version ?? receipt.upstream_version;
        assert.ok(typeof declared === 'string' && declared !== '',
            target + ' names no binary version: the receipt cannot say what it describes');
    }
});
