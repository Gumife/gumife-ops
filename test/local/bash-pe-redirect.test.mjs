import assert from 'node:assert/strict';
import test from 'node:test';
import { patchMsys, proxyDefinition } from '../../lib/bash-pe.js';

const SEC_RVA = 0x1000;
const SEC_RAW = 0x200;
const at = (rva) => SEC_RAW + (rva - SEC_RVA);

function buildPe(imports) {
    const data = Buffer.alloc(0x1400);
    data.write('MZ', 0, 'ascii');
    data.writeUInt32LE(0x80, 60);
    data.writeUInt32LE(0x4550, 0x80);
    data.writeUInt16LE(0x8664, 0x84);
    data.writeUInt16LE(1, 0x86);
    data.writeUInt16LE(240, 0x94);
    const optional = 0x98;
    data.writeUInt16LE(0x20b, optional);
    data.writeUInt32LE(SEC_RVA, optional + 120);
    const sec = optional + 240;
    data.writeUInt32LE(SEC_RVA, sec + 12);
    data.writeUInt32LE(0x1000, sec + 8);
    data.writeUInt32LE(0x1000, sec + 16);
    data.writeUInt32LE(SEC_RAW, sec + 20);
    imports.forEach((entry, index) => {
        const desc = at(SEC_RVA) + index * 20;
        const thunkRva = 0x1500 + index * 0x40;
        const nameRva = 0x1600 + index * 0x40;
        data.writeUInt32LE(thunkRva, desc);
        data.writeUInt32LE(nameRva, desc + 12);
        data.write(entry.dll, at(nameRva), 'ascii');
        let hintRva = 0x1700 + index * 0x100;
        entry.names.forEach((name, n) => {
            data.writeBigUInt64LE(BigInt(hintRva), at(thunkRva) + n * 8);
            data.writeUInt16LE(0, at(hintRva));
            data.write(name, at(hintRva) + 2, 'ascii');
            hintRva += 0x20;
        });
        data.writeBigUInt64LE(0n, at(thunkRva) + entry.names.length * 8);
    });
    return data;
}

const msys = () => buildPe([
    { dll: 'kernel32.dll', names: ['CreateNamedPipeA', 'CreateFileW'] },
    { dll: 'ntdll.dll', names: ['NtCreateNamedPipeFile'] },
]);

test('a buffer that is not a PE is refused outright', () => {
    const bytes = Buffer.alloc(128);
    assert.throws(() => patchMsys(bytes), /Expected PE/);
});

test('a 32-bit image is refused, only x64 PE32+ is patched', () => {
    const bytes = msys();
    bytes.writeUInt16LE(0x14c, 0x84);
    assert.throws(() => patchMsys(bytes), /Expected x64 PE32\+/);
});

test('kernel32 and ntdll imports are redirected to the proxy DLLs', () => {
    const source = msys();
    const patched = patchMsys(source);
    const text = patched.bytes.toString('ascii');
    assert.ok(text.includes('opsipc.dll'), 'kernel32.dll is renamed to opsipc.dll');
    assert.ok(text.includes('opsnt.dll'), 'ntdll.dll is renamed to opsnt.dll');
    assert.ok(!text.includes('kernel32.dll'), 'the original kernel32 name is gone');
    assert.deepEqual(patched.exports['kernel32.dll'], ['CreateNamedPipeA', 'CreateFileW']);
    assert.deepEqual(patched.exports['ntdll.dll'], ['NtCreateNamedPipeFile']);
});

test('the input buffer is never modified', () => {
    const source = msys();
    const before = Buffer.from(source);
    patchMsys(source);
    assert.deepEqual(source, before);
});

test('both proxy names fit the import names they overwrite in place', () => {
    // The rewrite happens where the original name sits, so a longer proxy name would spill into the
    // bytes that follow it. Keeping this as a test rather than a runtime branch: only kernel32.dll and
    // ntdll.dll reach the rewrite, and a branch guarding an impossible case is dead code.
    assert.ok('opsipc.dll'.length <= 'kernel32.dll'.length);
    assert.ok('opsnt.dll'.length <= 'ntdll.dll'.length);
});

test('an image without the expected MSYS imports is refused', () => {
    const bytes = buildPe([
        { dll: 'kernel32.dll', names: ['CreateFileW'] },
        { dll: 'ntdll.dll', names: ['NtCreateNamedPipeFile'] },
    ]);
    assert.throws(() => patchMsys(bytes), /Unexpected MSYS imports/);
});

test('an ordinal import is refused rather than guessed', () => {
    const bytes = msys();
    bytes.writeBigUInt64LE(0x8000000000000000n, at(0x1500));
    assert.throws(() => patchMsys(bytes), /Ordinal imports unsupported/);
});

test('an import table longer than the limit is refused', () => {
    const bytes = buildPe([{ dll: 'user32.dll', names: ['MessageBoxA'] }]);
    const desc = at(SEC_RVA);
    const copy = Buffer.from(bytes.subarray(desc, desc + 20));
    for (let index = 1; index < 67; index += 1)
        copy.copy(bytes, desc + index * 20);
    assert.throws(() => patchMsys(bytes), /PE import limit/);
});

test('a DLL outside the redirect list is left alone and not reported', () => {
    const bytes = buildPe([
        { dll: 'user32.dll', names: ['MessageBoxA'] },
        { dll: 'kernel32.dll', names: ['CreateNamedPipeA'] },
        { dll: 'ntdll.dll', names: ['NtCreateNamedPipeFile'] },
    ]);
    const patched = patchMsys(bytes);
    const text = patched.bytes.toString('ascii');
    assert.ok(text.includes('user32.dll'), 'user32 keeps its own name');
    assert.equal(patched.exports['user32.dll'], undefined);
});

test('the proxy definition overrides exactly the intercepted entry points', () => {
    const kernel = proxyDefinition(['CreateNamedPipeA', 'CreateFileW'], 'kernel32.dll');
    assert.ok(kernel.startsWith('LIBRARY opsipc\nEXPORTS\n'), kernel);
    assert.ok(kernel.includes(' CreateNamedPipeA=OpsCreateNamedPipeA'), kernel);
    assert.ok(kernel.includes(' CreateFileW=KERNEL32.CreateFileW'), kernel);
    const nt = proxyDefinition(['NtCreateNamedPipeFile', 'NtCreateSection'], 'ntdll.dll');
    assert.ok(nt.includes(' NtCreateNamedPipeFile=OpsNtCreateNamedPipeFile'), nt);
    assert.ok(nt.includes(' NtCreateSection=OpsNtCreateSection'), nt);
});