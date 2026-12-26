/**
 * The disk flag table and the memory flag table are deliberately different layouts.
 *
 * The snapshot record has no tombstone and no chain-detached flag, so lost-and-found sits
 * one bit lower on disk. Nothing converts between the two today; the risk is a future edit
 * that casts memory bits straight into the disk record, which would write every tombstone
 * as a lost-and-found directory and still decode without complaint. `format_tests.rs` pins
 * the same facts in Rust, but that test needs link.exe to run, so this copy exists to make
 * the invariant fail in a suite that always runs.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const read = (file) => readFileSync(path.join(root, 'native/crates/ops-index/src', file), 'utf8');

function table(source, name) {
    const found = {};
    const pattern = new RegExp('pub const ' + name + ': Self = Self\\(1 << (\\d+)\\);', 'gu');
    for (const hit of source.matchAll(pattern)) found[name + ':' + hit[1]] = true;
    return found;
}

const disk = read('snapshot/format.rs');
const memory = read('index/entry.rs');

// Disk: lost-and-found at bit 1, then placeholder at 2, non-unicode at 3.
for (const bit of ['LOST_FOUND:1', 'PLACEHOLDER:2', 'NON_UNICODE_NAME:3'])
    assert.ok(Object.hasOwn(table(disk, bit.split(':')[0]), bit), 'disk table keeps ' + bit);

// Memory keeps two flags the record does not have, so everything shifts up one bit.
for (const bit of ['LOST_FOUND:2', 'PLACEHOLDER:3', 'NON_UNICODE_NAME:4'])
    assert.ok(Object.hasOwn(table(memory, bit.split(':')[0]), bit), 'memory table keeps ' + bit);

// The record rejects anything above four bits; widening the table without widening this
// mask turns a new flag into a decode error for every reader of the newer file.
assert.match(disk, /bits & !0x0F/u, 'the record still accepts exactly four bits');

// And the reason the two tables cannot be merged: the record has no such flag.
assert.ok(!/TOMBSTONE/u.test(disk), 'the record has no tombstone flag to shift');
console.log('ok snapshot flag tables stay in their own layouts');