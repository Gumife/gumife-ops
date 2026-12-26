// Windows file publication used to restore the whole pre-edit FILE_BASIC_INFO, which reset
// LastWriteTime to its old value after write_file / edit_file / replace: an equal-length edit left
// (mtime, size) unchanged, so git index checks, .pyc files and mtime caches missed it. The same
// capture() refused the PINNED / UNPINNED retention hints as special storage, so editing a file
// marked "always keep on this device" failed with METADATA_UNSUPPORTED.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { WORKER_OUTPUT_BYTES } from '../../lib/execution/protocol.js';

const root = process.cwd();
const worker = path.join(root, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
// Under the workspace, never %TEMP%: this test binary inherits the workspace's Low mandatory
// label, and a Low process cannot write the medium-integrity temp directory.
const dir = path.join(root, 'native', 'target', 'test-tmp', 'file-metadata-' + randomUUID().slice(0, 8));
fs.mkdirSync(dir, { recursive: true });

/** The worker answers one flat JSON object per envelope; errors arrive as status 'error'. */
const ask = (tool, args, readOnly = false) => new Promise((resolve, reject) => {
    const envelope = { version: 1, requestId: randomUUID(), component: 'file',
        budget: { timeoutMs: 60000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root, scope: 'file-metadata', tool, args, read_only: readOnly, deny_roots: [], deny_credential_names: true } };
    const child = spawn(worker, ['--serve'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', chunk => { out += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { err += chunk.toString('utf8'); });
    child.on('close', () => {
        const line = out.trim().split(String.fromCharCode(10)).filter(Boolean).at(-1);
        if (!line)
            return reject(new Error('no answer from the worker: ' + err.trim()));
        try { resolve(JSON.parse(line)); } catch (error) { reject(error); }
    });
    // --serve returns to its read loop on EOF: without closing the pipe the child never exits.
    child.stdin.end(JSON.stringify(envelope) + String.fromCharCode(10));
});

const done = (answer, what) => {
    assert.equal(answer.status, 'completed', what + ': ' + JSON.stringify(answer.error ?? answer));
    return answer;
};
const stat = async file => done(await ask('stat', { path: file }, true), 'stat ' + file);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('an equal-length overwrite still advances LastWriteTime', async () => {
    const file = path.join(dir, 'overwrite.txt');
    done(await ask('write_file', { path: file, content: 'A'.repeat(64), expectedRevision: 'absent' }), 'create');
    const before = await stat(file);
    await pause(1200);
    done(await ask('write_file', { path: file, content: 'B'.repeat(64), expectedRevision: before.revision }), 'overwrite');
    const after = await stat(file);
    assert.equal(after.bytes, before.bytes, 'the overwrite kept the length, so (mtime, size) can only differ by mtime');
    assert.ok(after.modifiedMs > before.modifiedMs,
        'LastWriteTime must move after an equal-length overwrite: ' + before.modifiedMs + ' -> ' + after.modifiedMs);
});

test('an equal-length edit still advances LastWriteTime', async () => {
    const file = path.join(dir, 'edit.txt');
    done(await ask('write_file', { path: file, content: 'x'.repeat(20) + 'UNIQUE00', expectedRevision: 'absent' }), 'create');
    const before = await stat(file);
    await pause(1200);
    done(await ask('edit_file', { path: file, expectedRevision: before.revision,
        edits: [{ oldText: 'UNIQUE00', newText: 'UNIQUE11' }] }), 'edit');
    const after = await stat(file);
    assert.equal(after.bytes, before.bytes);
    assert.ok(after.modifiedMs > before.modifiedMs,
        'an edit must move LastWriteTime: ' + before.modifiedMs + ' -> ' + after.modifiedMs);
});

test('copy keeps the source timestamp instead of stamping the copy', async () => {
    const source = path.join(dir, 'source-copy.txt');
    const destination = path.join(dir, 'destination-copy.txt');
    done(await ask('write_file', { path: source, content: 'COPY' + String.fromCharCode(10), expectedRevision: 'absent' }), 'create');
    const before = await stat(source);
    await pause(1200);
    done(await ask('copy', { path: source, to: destination, expectedRevision: before.revision }), 'copy');
    const after = await stat(destination);
    assert.equal(after.modifiedMs, before.modifiedMs, 'a copy that is not a replacement keeps the source time');
});

// The two retention hints can only be set through a P/Invoke hop; node cannot express them.
const retentionHint = (file, bit) => {
    const script = [
        "Add-Type -TypeDefinition @'",
        'using System; using System.Runtime.InteropServices;',
        'public static class AttrSeed {',
        ' [StructLayout(LayoutKind.Sequential)] public struct B { public long c,a,w,ch; public uint f; }',
        ' [DllImport("kernel32.dll", SetLastError=true)] public static extern bool GetFileInformationByHandleEx(IntPtr h,int cls,out B i,uint s);',
        ' [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetFileInformationByHandle(IntPtr h,int cls,ref B i,uint s);',
        ' public static string Seed(string p,uint bit){ using(var fs=new System.IO.FileStream(p,System.IO.FileMode.Open,System.IO.FileAccess.ReadWrite,System.IO.FileShare.ReadWrite)){ var h=fs.SafeFileHandle.DangerousGetHandle(); B i; GetFileInformationByHandleEx(h,0,out i,(uint)Marshal.SizeOf(typeof(B))); i.f=i.f|bit; if(!SetFileInformationByHandle(h,0,ref i,(uint)Marshal.SizeOf(typeof(B)))) return "FAIL " + Marshal.GetLastWin32Error(); B j; GetFileInformationByHandleEx(h,0,out j,(uint)Marshal.SizeOf(typeof(B))); return "OK 0x" + j.f.ToString("X"); } }',
        '}',
        "'@",
        "[AttrSeed]::Seed('" + file + "', " + bit + ')',
    ].join(String.fromCharCode(10));
    const run = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' });
    const text = (run.stdout || '').trim();
    const match = /^OK 0x([0-9A-F]+)$/.exec(text);
    return match ? Number.parseInt(match[1], 16) : null;
};

for (const [name, bit] of [['pinned', 0x00080000], ['unpinned', 0x00100000]]) {
    test('a ' + name + ' file can be rewritten and edited, and keeps its hint', async t => {
        const file = path.join(dir, name + '.txt');
        done(await ask('write_file', { path: file, content: 'BASE' + String.fromCharCode(10), expectedRevision: 'absent' }), 'create');
        const seeded = retentionHint(file, bit);
        if (seeded === null) {
            t.skip('this host cannot set the ' + name + ' hint');
            return;
        }
        assert.equal(seeded & bit, bit, 'the hint is in place before the write');
        const before = await stat(file);
        done(await ask('write_file', { path: file, content: 'NEXT' + String.fromCharCode(10), expectedRevision: before.revision }),
            'overwrite of a ' + name + ' file');
        done(await ask('edit_file', { path: file, expectedRevision: (await stat(file)).revision,
            edits: [{ oldText: 'NEXT', newText: 'EDIT' }] }), 'edit of a ' + name + ' file');
        const kept = retentionHint(file, 0);
        assert.equal(kept & bit, bit, 'the ' + name + ' hint survives write and edit: 0x' + kept.toString(16));
    });
}
