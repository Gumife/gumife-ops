// The stage step used to write a five-key receipt from scratch, so every build deleted the
// hand-written record of where the worker binary came from; two tests read that record and went
// red on work unrelated to them. buildReceipt keeps what was written and replaces what was measured.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildReceipt, provenanceVerdict } from '../../lib/execution/provenance.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1')), '../..');
const owned = {
    version: '0.6.0-local.1',
    target: 'win32-x64',
    executable: 'dsh-ops-worker.exe',
    sha256: 'a'.repeat(64),
    staged_at: '2026-12-15',
    source: 'native/Cargo.lock + native/src + native/windows-metadata + native/crates; original MIT Rust core',
};
const written = {
    upstream_version: '0.5.7',
    upstream_sha256: 'b'.repeat(64),
    toolchain: 'rustc 1.96.0, MSVC 14.44.35207',
    note: 'picked upstream 4afc2851 and adapted two call sites',
};

test('a written receipt keeps its provenance and takes the facts this build measured', () => {
    const receipt = buildReceipt({ ...written, ...owned, version: '0.5.7', sha256: 'c'.repeat(64), staged_at: '2026-01-01' }, owned);
    assert.equal(receipt.upstream_version, '0.5.7');
    assert.equal(receipt.upstream_sha256, 'b'.repeat(64));
    assert.equal(receipt.toolchain, 'rustc 1.96.0, MSVC 14.44.35207');
    assert.equal(receipt.note, 'picked upstream 4afc2851 and adapted two call sites');
    assert.equal(receipt.version, '0.6.0-local.1');
    assert.equal(receipt.sha256, 'a'.repeat(64));
    assert.equal(receipt.staged_at, '2026-12-15');
});

test('the first stage of a target writes only the facts it measured', () => {
    assert.deepEqual(buildReceipt(null, owned), owned);
});

test('a receipt that is not an object cannot smuggle fields into the merge', () => {
    for (const bad of ['text', 7, ['a'], true])
        assert.deepEqual(buildReceipt(bad, owned), owned, JSON.stringify(bad));
});

test('the merged receipt still satisfies the identity the gate checks', () => {
    const receipt = buildReceipt({ ...written, version: '0.5.7' }, owned);
    assert.equal(provenanceVerdict(receipt, { version: owned.version, target: owned.target, name: owned.executable, sha256: owned.sha256 }).ok, true);
});

test('stage composes through buildReceipt instead of writing a literal receipt', () => {
    const source = readFileSync(path.join(root, 'bin', 'native-runtime.mjs'), 'utf8');
    assert.match(source, /buildReceipt\(previous,owned\)/u, 'stage must merge into the receipt on disk');
    assert.doesNotMatch(source, /writeFileSync\(path\.join\(directory,'provenance\.json'\),\.JSON\.stringify\(\{version,target/u,
        'a literal receipt would drop the hand-written provenance again');
    // An ISO slice reports yesterday for a build after local midnight east of UTC.
    assert.match(source, /staged_at:localDate\(\)/u, 'the stage date is a local calendar date');
});
