import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NOT_CHECKED, RECEIPT_VERSION, ISSUE_SEVERITY, receiptFor } from '../../lib/integration/receipts.js';
import { diagnose } from '../../lib/integration/diagnostics.js';

const here = dirname(fileURLToPath(import.meta.url));
const DIAGNOSTICS = readFileSync(join(here, '..', '..', 'lib', 'integration', 'diagnostics.js'), 'utf8');

test('a finding defaults to unverified with a code locator', () => {
    const receipt = receiptFor('PUBLICATION_UNAVAILABLE', 'two tools are missing');
    assert.equal(receipt.code, 'PUBLICATION_UNAVAILABLE');
    assert.equal(receipt.message, 'two tools are missing');
    assert.equal(receipt.severity, 'medium');
    assert.equal(receipt.locator, 'code:PUBLICATION_UNAVAILABLE');
    assert.equal(receipt.current, null);
    assert.equal(receipt.suggested, '');
    assert.equal(receipt.verified, false);
});

test('an observed finding carries its locator, current value and suggestion', () => {
    const receipt = receiptFor('SHELL_UNAVAILABLE', 'bash is unavailable', {
        locator: 'config:bashPath', current: 'missing (no pinned payload)', suggested: 'Run provision-shells --bash.', verified: true,
    });
    assert.equal(receipt.severity, 'high');
    assert.equal(receipt.locator, 'config:bashPath');
    assert.equal(receipt.current, 'missing (no pinned payload)');
    assert.equal(receipt.suggested, 'Run provision-shells --bash.');
    assert.equal(receipt.verified, true);
});

test('an unknown code still produces a shaped finding', () => {
    const receipt = receiptFor('SOMETHING_NEW', 'a new finding');
    assert.equal(receipt.severity, 'medium');
    assert.equal(receipt.verified, false);
});

test('every finding code the module raises has a declared severity', () => {
    const raised = [...DIAGNOSTICS.matchAll(/issue\('([A-Z_]+)'/gu)].map(match => match[1]);
    assert.ok(raised.length >= 7, 'the scan sees the findings');
    for (const code of new Set(raised))
        assert.ok(Object.hasOwn(ISSUE_SEVERITY, code), `${code} has no severity`);
});

test('every raised finding passes a locator', () => {
    const raised = [...DIAGNOSTICS.matchAll(/issue\('([A-Z_]+)'/gu)].length;
    const located = [...DIAGNOSTICS.matchAll(/locator:/gu)].length;
    assert.ok(raised > 0, 'the scan sees the findings');
    assert.ok(located >= raised, 'each finding names where it was observed');
});

test('the diagnosis carries a receipt envelope', () => {
    assert.match(DIAGNOSTICS, /receipt: \{ version: RECEIPT_VERSION/u);
    assert.match(DIAGNOSTICS, /checkedAt: new Date\(\)\.toISOString\(\)/u);
    assert.match(DIAGNOSTICS, /notChecked: NOT_CHECKED/u);
    assert.equal(RECEIPT_VERSION, 1);
});

test('unchecked dimensions are stated, with reasons', () => {
    assert.equal(NOT_CHECKED.length, 3);
    for (const entry of NOT_CHECKED) {
        assert.equal(typeof entry.dimension, 'string');
        assert.ok(entry.dimension.length > 0);
        assert.ok(entry.reason.length > 20, `${entry.dimension} explains why it is out of scope`);
    }
    assert.ok(Object.isFrozen(NOT_CHECKED));
    assert.ok(Object.isFrozen(NOT_CHECKED[0]));
});

test('a host without services produces a verified high finding and a full receipt', async () => {
    const ctx = { get: () => undefined, logger: { warn() { }, info() { } }, on() { }, effect() { }, inject() { } };
    const diagnosis = await diagnose(ctx, {});
    assert.equal(diagnosis.state, 'not-selected');
    const admission = diagnosis.issues.find(row => row.code === 'ADMISSION_UNAVAILABLE');
    assert.ok(admission, 'the missing tools service is reported');
    assert.equal(admission.severity, 'high');
    assert.equal(admission.locator, 'host:tools.resolve');
    assert.equal(admission.verified, true);
    assert.match(admission.message, /Tool admission failed/u);
    assert.ok(admission.suggested.length > 0);
    assert.equal(diagnosis.receipt.version, 1);
    assert.match(diagnosis.receipt.checkedAt, /^\d{4}-\d{2}-\d{2}T/u);
    assert.equal(diagnosis.receipt.notChecked.length, 3);
    for (const finding of diagnosis.issues)
        assert.equal(typeof finding.verified, 'boolean');
});
