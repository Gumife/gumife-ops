// The DOCX reader claims three things that matter: paragraphs and table cells keep
// their coordinates, text inside a content control is still text, and an unsupported
// construct is refused with the paragraphs that were complete rather than silently
// dropped. Each is driven through the packaged worker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { WORKER_OUTPUT_BYTES } from '../../lib/execution/protocol.js';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const WORKER = path.join(ROOT, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
const SANDBOX = path.resolve(ROOT, '..', '.scratch', 'docx-contract');
const IO = path.resolve(ROOT, '..', '.scratch', 'docx-contract-io');

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
const crc32 = (buffer) => {
    let c = 0xffffffff;
    for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};

/** A stored (uncompressed) ZIP; the reader accepts stored entries and this keeps the fixture readable. */
function zip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const [name, content] of entries) {
        const data = Buffer.from(content, 'utf8');
        const nameBytes = Buffer.from(name, 'utf8');
        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50, 0);
        header.writeUInt16LE(20, 4);
        header.writeUInt32LE(crc32(data), 14);
        header.writeUInt32LE(data.length, 18);
        header.writeUInt32LE(data.length, 22);
        header.writeUInt16LE(nameBytes.length, 26);
        locals.push(header, nameBytes, data);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt32LE(crc32(data), 16);
        central.writeUInt32LE(data.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(nameBytes.length, 28);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, nameBytes);
        offset += 30 + nameBytes.length + data.length;
    }
    const centralBuffer = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(centralBuffer.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, centralBuffer, end]);
}

const NAMESPACES = {
    w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
    rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
};

function docx(body) {
    const types = `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="${NAMESPACES.ct}"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
    const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${NAMESPACES.rel}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
    const document = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${NAMESPACES.w}"><w:body>${body}</w:body></w:document>`;
    return zip([['[Content_Types].xml', types], ['_rels/.rels', rels], ['word/document.xml', document]]);
}

const paragraph = (text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

function call(name) {
    mkdirSync(IO, { recursive: true });
    const request = path.join(IO, `request-${name}.json`);
    const answer = `${request}.answer`;
    const file = path.join(SANDBOX, `${name}.docx`);
    const envelope = {
        version: 1,
        requestId: `docx-${name}`,
        component: 'file',
        budget: { timeoutMs: 30000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root: SANDBOX, scope: 'docx-contract', tool: 'read_docx', args: { path: file }, read_only: true, deny_roots: [], deny_credential_names: true },
    };
    writeFileSync(request, JSON.stringify(envelope));
    rmSync(answer, { force: true });
    const spawned = spawnSync('bash', ['-c', `"${WORKER}" < "${request}" > "${answer}"`], { stdio: 'ignore' });
    assert.equal(spawned.status, 0, `the worker exited ${spawned.status}`);
    assert.ok(existsSync(answer), "the worker wrote no answer");
    return JSON.parse(readFileSync(answer, 'utf8'));
}

function write(name, body) {
    mkdirSync(SANDBOX, { recursive: true });
    writeFileSync(path.join(SANDBOX, `${name}.docx`), docx(body));
    return call(name);
}

const behavioural = process.platform === 'win32' && existsSync(WORKER);

test('paragraphs and table cells keep their coordinates', { skip: !behavioural && 'needs the win32 payload' }, () => {
    rmSync(SANDBOX, { recursive: true, force: true });
    const table = `<w:tbl><w:tr><w:tc>${paragraph('c11')}</w:tc><w:tc>${paragraph('c12')}</w:tc></w:tr><w:tr><w:tc>${paragraph('c21')}</w:tc><w:tc>${paragraph('c22')}</w:tc></w:tr></w:tbl>`;
    const answer = write('coordinates', paragraph('first') + table + paragraph('last'));
    assert.equal(answer.status, 'completed', JSON.stringify(answer.error ?? {}).slice(0, 200));
    const items = answer.items ?? [];
    assert.deepEqual(items.map(item => item.text), ['first', 'c11', 'c12', 'c21', 'c22', 'last']);
    const cells = items.filter(item => item.table !== undefined);
    assert.deepEqual(cells.map(cell => [cell.row, cell.cell]), [[1, 1], [1, 2], [2, 1], [2, 2]]);
    assert.equal(answer.complete, true);
});

test('text inside a content control is still text', { skip: !behavioural && 'needs the win32 payload' }, () => {
    rmSync(SANDBOX, { recursive: true, force: true });
    const body = paragraph('before') + `<w:sdt><w:sdtPr><w:id w:val="7"/></w:sdtPr><w:sdtContent>${paragraph('inside control')}</w:sdtContent></w:sdt>` + paragraph('after');
    const answer = write('content-control', body);
    assert.equal(answer.status, 'completed', JSON.stringify(answer.error ?? {}).slice(0, 200));
    assert.deepEqual((answer.items ?? []).map(item => item.text), ['before', 'inside control', 'after']);
});

test('a nested table is refused, and the complete paragraphs are kept', { skip: !behavioural && 'needs the win32 payload' }, () => {
    rmSync(SANDBOX, { recursive: true, force: true });
    const inner = `<w:tbl><w:tr><w:tc>${paragraph('nested')}</w:tc></w:tr></w:tbl>`;
    const body = paragraph('kept one') + `<w:tbl><w:tr><w:tc>${paragraph('outer')}${inner}</w:tc></w:tr></w:tbl>`;
    const answer = write('nested-table', body);
    // `partial_completion` is the only partial spelling the worker emits now; `error` is the other
    // shape this branch can take when the reader rejects the file outright.
    assert.ok(['partial_completion', 'error'].includes(answer.status), `status ${answer.status}`);
    assert.equal(answer.error?.code, 'UNSUPPORTED_DOCUMENT', JSON.stringify(answer.error).slice(0, 200));
    assert.equal(answer.complete, false, "an unobserved suffix is not complete");
    assert.deepEqual((answer.items ?? []).map(item => item.text), ['kept one', 'outer']);
    assert.match(String(answer.nextAction ?? ''), /Do not treat this scope as the full rendered document/);
});