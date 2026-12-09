/** The contract document is derived, so it can be pinned: if the catalogue or the error table
 * moves and the document does not, this fails. Regenerate with `npm run contracts:build` and
 * treat the diff as a contract change. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateContracts } from '../../bin/gen-tool-contracts.mjs';
import { CAPABILITIES } from '../../lib/capabilities/registry.js';
import { ERROR_CODES } from '../../lib/kernel/errors.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOC = path.join(ROOT, 'docs', 'tool-contracts.md');

test('docs/tool-contracts.md matches the catalogue', () => {
    assert.equal(readFileSync(DOC, 'utf8'), generateContracts());
});

test('every capability and every error code is named', () => {
    const doc = generateContracts();
    for (const capability of CAPABILITIES)
        assert.ok(doc.includes('`' + capability.rawName + '`'), 'missing tool ' + capability.rawName);
    for (const code of ERROR_CODES)
        assert.ok(doc.includes('`' + code + '`'), 'missing code ' + code);
});

test('the generator reads the catalogue instead of a copy of it', () => {
    const renamed = CAPABILITIES.map((capability) => capability.rawName === 'grep' ? { ...capability, mutates: true, availability: 'discoverable' } : capability);
    const doc = generateContracts(renamed);
    assert.match(doc, /\| `grep` \| file \| discoverable \| 是 \|/u);
    assert.notEqual(doc, generateContracts());
});

test('a removed capability disappears from the document', () => {
    const fewer = CAPABILITIES.filter((capability) => capability.rawName !== 'replace');
    const doc = generateContracts(fewer);
    assert.ok(!doc.includes('### `replace`'));
    assert.notEqual(doc, generateContracts());
});
