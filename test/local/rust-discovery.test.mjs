// `findCargo` promises the exact toolchain that produced the binary, and an explicitly named one
// must not silently give way to whatever cargo is installed next.
import assert from 'node:assert/strict';
import test from 'node:test';
import { findCargo } from '../../lib/rust.js';

test('an explicit DSH_OPS_CARGO that does not exist fails instead of falling back', () => {
    const env = { ...process.env, DSH_OPS_CARGO: "E:/no/such/dir/cargo.exe" };
    assert.throws(
        () => findCargo({ env, platform: "win32" }),
        /DSH_OPS_CARGO does not name a working cargo/u,
    );
});

test('an explicit DSH_OPS_CARGO that is not cargo fails with what it said', () => {
    const env = { ...process.env, DSH_OPS_CARGO: process.execPath };
    assert.throws(
        () => findCargo({ env, platform: process.platform }),
        /DSH_OPS_CARGO does not name a working cargo/u,
    );
});

test('the ambient toolchain is found and its version is recorded', () => {
    const env = { ...process.env };
    delete env.DSH_OPS_CARGO;
    delete env.CARGO_HOME;
    let found;
    try {
        found = findCargo({ env, platform: process.platform });
    }
    catch {
        return; // no toolchain on this machine: nothing to assert beyond the refusals above
    }
    assert.match(found.file, /cargo(\.exe)?$/u);
    assert.match(found.version, /^cargo /u);
    assert.equal(typeof found.source, "string");
});
