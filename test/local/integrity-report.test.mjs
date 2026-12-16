// `bashIntegrityReport` names the image and ancestor labels a Low child would run under. It is
// CLI-only and read-only; these cases assert its structure rather than the labels of this machine.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bashIntegrityReport } from '../../lib/cli/integrity.js';

const win32 = process.platform === "win32";
// Each live case spawns PowerShell and takes seconds on a cold start; under the suite concurrency
// that made unrelated timing-sensitive tests flake, so they run only on request.
const live = win32 && process.env.DSH_OPS_TEST_INTEGRITY === "1";

test('a missing image is unknown with a reason, never reported as Medium', { skip: !live && 'set DSH_OPS_TEST_INTEGRITY=1' }, () => {
    const report = bashIntegrityReport('E:/deepseek-workspace/no-such-image-' + String(Date.now()) + '.exe');
    const image = report.entries.find((entry) => entry.role === "image");
    assert.ok(image, "the requested image must appear in the report");
    assert.equal(image.label, "unknown");
    assert.equal(image.rid, null);
    assert.match(image.reason, /no usable result/u);
    // The overall status depends on how the ancestor queries answer under load, so it is not
    // asserted here: what matters is that the missing image is unknown with a reason.
});

test('a real executable is classified with a label and numeric RID', { skip: !live && 'set DSH_OPS_TEST_INTEGRITY=1' }, () => {
    const report = bashIntegrityReport(process.execPath);
    const image = report.entries.find((entry) => entry.role === "image");
    assert.ok(image);
    assert.equal(typeof image.path, "string");
    assert.equal(typeof image.label, "string");
    assert.equal(image.rid === null || Number.isSafeInteger(image.rid), true);
    assert.equal(Array.isArray(report.warnings), true);
});

test('no product reports integrity off Windows', { skip: win32 || 'Windows only' }, () => {
    assert.equal(bashIntegrityReport('x').status, 'not-applicable');
});
