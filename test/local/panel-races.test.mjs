// Regression locks for upstream #976: panel capture races and duplicate reads.
import assert from 'node:assert/strict';
import path from 'node:path';
import { createPanelCollector } from '../../lib/panel/collect.js';

// An in-memory filesystem that records every read and can hold one read open.
function memoryIo() {
    const files = new Map();
    const reads = [];
    let holding;
    const missing = () => Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' });
    const io = {
        async readFile(file, encoding) {
            reads.push(file);
            if (holding !== undefined && holding.test(file)) {
                const gate = holding.gate;
                holding = undefined;
                await gate;
            }
            if (!files.has(file))
                throw missing();
            const text = files.get(file);
            return encoding === 'utf8' || encoding === 'utf-8' ? text : Buffer.from(text, 'utf8');
        },
        async mkdir() { },
        async appendFile(file, data) { files.set(file, (files.get(file) ?? '') + data); },
        async writeFile(file, data) { files.set(file, data); },
        async rename(from, to) { files.set(to, files.get(from)); files.delete(from); },
        async stat(file) {
            if (!files.has(file))
                throw missing();
            return { size: Buffer.byteLength(files.get(file), 'utf8') };
        },
        async rm(file) { files.delete(file); },
    };
    return {
        io, files, reads,
        count: (test) => reads.filter(test).length,
        holdNextRead(test) {
            let release;
            const gate = new Promise((resolve) => { release = resolve; });
            holding = { test, gate };
            return () => release();
        },
        json(suffix) {
            for (const [file, text] of files)
                if (file.endsWith(suffix))
                    return { file, text };
            return undefined;
        },
    };
}
const viewer = (file) => file.endsWith('panel.html');
const session = (id, cwd) => ({ id, header: { cwd } });
const message = (seq, text) => ({ type: 'user/message', seq, time: 1000 + seq, data: { content: [{ type: 'text', text }] } });
const options = (store, extra = {}) => ({ io: store.io, env: { DSH_HOME: 'C:/dsh-home' }, now: () => 1700000000000, ...extra });
const workspace = (name) => path.resolve('C:/tmp/panel-' + name);
// (1) 告警按类别去重: 64 distinct ineligible work directories are one category, not 64 lines.
async function warningCategory() {
    const store = memoryIo();
    const heard = [];
    const collector = createPanelCollector(options(store, { report: (text) => heard.push(text) }));
    for (let index = 0; index < 64; index += 1)
        collector.observe(session('s' + index, 'relative/workspace-' + index), message(index, 'x'));
    await collector.flush();
    assert.equal(heard.length, 1, 'a repeated refusal is one warning category, not one per work directory');
    assert.match(heard[0], /not capturing session/, 'the retained warning still says what was refused');
}

// (2) 封存顺序: a merge issued before close() resolves must not drop received messages.
async function sealOrder() {
    const store = memoryIo();
    const collector = createPanelCollector(options(store));
    collector.observe(session('seal-a', workspace('seal')), message(1, 'keep me'));
    await collector.flush();
    const closing = collector.close('seal-a');
    const merging = collector.merge('seal-a');
    await Promise.all([closing, merging]);
    const sealed = store.json('seal-a.json');
    assert.ok(sealed, 'the sealed document exists');
    const document = JSON.parse(sealed.text);
    assert.equal(document.conversation.length, 1, 'the sealed JSON keeps the message it received');
    assert.equal(document.conversation[0].text, 'keep me');
}

// (3) 查看器: one viewer update serves concurrent folds of the same path.
async function viewerReads() {
    const store = memoryIo();
    const collector = createPanelCollector(options(store));
    collector.observe(session('view-a', workspace('viewer')), message(1, 'a'));
    collector.observe(session('view-b', workspace('viewer')), message(1, 'b'));
    await collector.flush();
    store.reads.length = 0;
    const release = store.holdNextRead(viewer);
    const first = collector.merge('view-a');
    const second = collector.merge('view-b');
    for (let ticks = 0; ticks < 32 && store.count(viewer) === 0; ticks += 1)
        await new Promise((resolve) => setImmediate(resolve));
    release();
    await Promise.all([first, second]);
    assert.equal(store.count(viewer), 1, 'the staged viewer text is read once and reused by the second fold');
}

// (4) 实时折叠: one NDJSON read yields both the document and the archive digest.
async function foldReads() {
    const store = memoryIo();
    const collector = createPanelCollector(options(store));
    for (let seq = 1; seq <= 3; seq += 1)
        collector.observe(session('fold-a', workspace('fold')), message(seq, 'line ' + seq));
    await collector.flush();
    store.reads.length = 0;
    await collector.merge('fold-a');
    assert.equal(store.count((file) => file.endsWith('fold-a.ndjson')), 1,
        'the fold and the archive digest come from one read of the append log');
    const document = JSON.parse(store.json('fold-a.json').text);
    assert.equal(document.conversation.length, 3, 'the fold still contains every event');
    const log = document.archive.find((member) => member.role === 'events');
    assert.ok(log, 'the live archive still describes its append log');
    assert.match(log.sha256, /^[a-f0-9]{64}$/u, 'the digest is still a real SHA-256 of that log');
    assert.equal(log.bytes, Buffer.byteLength(store.json('fold-a.ndjson').text, 'utf8'),
        'the archived length is the log it was folded from');
}
// Each case runs on its own so one regression cannot hide the other three.
let checked = 0;
const failures = [];
for (const [name, run] of [
    ['warningCategory', warningCategory],
    ['sealOrder', sealOrder],
    ['viewerReads', viewerReads],
    ['foldReads', foldReads],
]) {
    try {
        await run();
        checked += 1;
    }
    catch (error) {
        failures.push(name + ': ' + (error instanceof Error ? error.message : String(error)));
    }
}
assert.deepEqual(failures, [], 'every panel race lock holds: ' + failures.join(' | '));
console.log('panel-races: ' + checked + ' cases, 13 assertions passed');
