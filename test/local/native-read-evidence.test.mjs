import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { exactJson, observeRead, unchangedContent } from '../../lib/projections/native/read-observation.js';
import { generation, readRecord, requestProof } from '../../lib/projections/native/read-evidence.js';

const REV = 'a'.repeat(64);
const dir = mkdtempSync(join(tmpdir(), 'ops-read-evidence-'));
const file = join(dir, 'note.txt');
const body = 'alpha';
writeFileSync(file, body, 'utf8');
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

const container = (text, extra = {}) => ({ status: 'completed', revision: REV, bytes: Buffer.byteLength(body), items: [{ path: file, line: 1, text }], ...extra });
const tool = { name: 'ops_read_file', output: { render: (_args, value) => [{ type: 'text', text: exactJson(value.items) }] } };
const resultFor = (value) => ({ isError: false, value, content: tool.output.render({}, value) });
const execFor = (extra = {}) => ({ name: 'ops_read_file', parent: undefined, agent: {}, signal: { aborted: false }, arguments: { files: [file] }, ...extra });

test('exactJson orders keys so two equal documents compare equal', () => {
    assert.equal(exactJson({ b: 1, a: 2 }), exactJson({ a: 2, b: 1 }));
    assert.notEqual(exactJson({ a: 1 }), exactJson({ a: 2 }));
    assert.equal(exactJson(undefined), 'undefined');
    assert.equal(exactJson([1, undefined]), '[1,undefined]');
});

test('generation only trusts a non-negative safe integer', () => {
    assert.equal(generation({ surface: { contentGeneration: 0 } }), 0);
    assert.equal(generation({ surface: { contentGeneration: 7 } }), 7);
    assert.equal(generation({ surface: { contentGeneration: -1 } }), undefined);
    assert.equal(generation({ surface: { contentGeneration: 1.5 } }), undefined);
    assert.equal(generation({}), undefined);
    assert.equal(generation({ get surface() { throw new Error('gone'); } }), undefined);
});

test('readRecord keeps call identity and arguments, not just the body', () => {
    const record = readRecord({ body: body, key: 'k' }, { callId: 'c1', name: 'ops_read_files', arguments: { files: [file] } });
    assert.equal(record.callId, 'c1');
    assert.equal(record.name, 'ops_read_files');
    assert.equal(record.args, exactJson({ files: [file] }));
    assert.equal(record.body, body);
});

test('a proof needs the exact role, source, identity and body in the request', () => {
    const entry = { key: 'k', body: body, callId: 'c1', name: 'ops_read_files', args: exactJson({ files: [file] }), messageId: 'm1' };
    const call = { type: 'tool-call', id: 'c1', name: 'ops_read_files', arguments: exactJson({ files: [file] }) };
    const messages = [
        { role: 'assistant', source: { kind: 'model' }, content: [call] },
        { role: 'tool', id: 'm1', toolCallId: 'c1', isError: false, source: { kind: 'tool', callId: 'c1' }, content: [{ type: 'text', text: body }] },
    ];
    const proof = requestProof({ messages }, { records: [entry] });
    assert.equal(proof.get(entry), 'm1');
    const wrongBody = [{ ...messages[1], content: [{ type: 'text', text: 'beta' }] }];
    assert.equal(requestProof({ messages: [messages[0], ...wrongBody] }, { records: [entry] }).size, 0);
    const wrongSource = [{ ...messages[1], source: { kind: 'tool', callId: 'c9' } }];
    assert.equal(requestProof({ messages: [messages[0], ...wrongSource] }, { records: [entry] }).size, 0);
    const wrongArgs = [{ ...messages[0], content: [{ ...call, arguments: exactJson({ files: ['other'] }) }] }];
    assert.equal(requestProof({ messages: [wrongArgs[0], messages[1]] }, { records: [entry] }).size, 0);
    assert.equal(requestProof({ messages: [messages[0], messages[1], messages[1]] }, { records: [entry] }).size, 0);
    assert.equal(requestProof({ messages }, { records: [{ ...entry, messageId: undefined }] }).size, 0);
});

test('an unchanged notice is only offered when it is actually shorter', () => {
    const numbered = Array.from({ length: 20 }, (_, index) => `${index + 1} | alpha beta gamma`).join('\n');
    const compact = unchangedContent(numbered, 'c1', 'm1');
    assert.ok(compact.includes('Unchanged file range'));
    assert.ok(compact.includes('c1') && compact.includes('m1'));
    assert.ok(Buffer.byteLength(compact) < Buffer.byteLength(numbered));
    assert.equal(unchangedContent('alpha', 'c1', 'm1'), undefined);
    const notice = 'x'.repeat(400);
    assert.equal(unchangedContent(notice, 'c1', 'm1'), undefined);
});

test('observeRead accepts one fresh read of one unchanged file', () => {
    const value = container('alpha');
    const observation = observeRead(tool, execFor(), resultFor(value));
    assert.ok(observation);
    assert.equal(observation.body, exactJson(value.items));
});

test('observeRead refuses every shape that is not proof of a fresh identical read', () => {
    const base = container('alpha');
    const cases = [
        ['an error result', { ...resultFor(base), isError: true }, {}],
        ['an aborted call', resultFor(base), { signal: { aborted: true } }],
        ['a nested call', resultFor(base), { parent: 'p' }],
        ['a container error', resultFor({ ...base, error: 'boom' }), {}],
        ['a storage error', resultFor({ ...base, storageError: 'disk' }), {}],
        ['a reference', resultFor({ ...base, reference: 'ref' }), {}],
        ['a bad revision', resultFor({ ...base, revision: 'abc' }), {}],
        ['a size mismatch', resultFor({ ...base, bytes: 99 }), {}],
        ['an empty item list', resultFor({ ...base, items: [] }), {}],
        ['a truncated line', resultFor({ ...base, items: [{ path: file, line: 1, text: 'x', truncatedInLine: true }] }), {}],
        ['a hex view', resultFor({ ...base, items: [{ path: file, line: 1, text: 'x', view: 'hex' }] }), {}],
        ['a relative path', resultFor({ ...base, items: [{ path: 'note.txt', line: 1, text: 'x' }] }), {}],
        ['a bad line number', resultFor({ ...base, items: [{ path: file, line: 0, text: 'x' }] }), {}],
        ['two different files', resultFor({ ...base, items: [{ path: file, line: 1, text: 'x' }, { path: dir, line: 2, text: 'y' }] }), {}],
    ];
    for (const [label, result, execExtra] of cases)
        assert.equal(observeRead(tool, execFor(execExtra), result), undefined, label);
});

test('observeRead refuses output the trusted renderer did not produce', () => {
    const value = container('alpha');
    const result = resultFor(value);
    const rewritten = { ...result, content: [{ type: 'text', text: 'rewritten by a later policy' }] };
    assert.equal(observeRead(tool, execFor(), rewritten), undefined);
    const extraBlock = { ...result, content: [...result.content, { type: 'text', text: 'second' }] };
    assert.equal(observeRead(tool, execFor(), extraBlock), undefined);
    const truncated = { ...result, content: [{ type: 'text', text: result.content[0].text + '\nTruncatedBy: output-budget' }] };
    assert.equal(observeRead(tool, execFor(), truncated), undefined);
});

test('a symlinked file is never evidence, even when everything else matches', () => {
    const link = join(dir, 'link.txt');
    try {
        symlinkSync(file, link);
    }
    catch {
        return;
    }
    const value = { ...container('alpha'), items: [{ path: link, line: 1, text: 'alpha' }] };
    assert.equal(observeRead(tool, execFor(), resultFor(value)), undefined);
});