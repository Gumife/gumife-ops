import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FILE_TOOLS, PTC_TOOLS } from '../../lib/capabilities/registry.js';
import { PACKAGE_ROOT } from '../../lib/paths.js';
import { INDEXED_TOOL_ID, isIndexedToolId, loadToolIndex, parseToolIndex, searchToolIndex } from '../../lib/ptc/tool-index.js';
import { parsePtcConfig } from '../../lib/ptc/config.js';
import { resolveModeConfig } from '../../lib/presets/config.js';

const entry = (over = {}) => ({ id: 'read', name: 'Read files', description: 'Read one file.', executor: 'read_files', ...over });
const doc = (...tools) => ({ version: 1, tools });

// The catalog is the ops-ptc directory: a small, validated, editable list of what the
// row can mount. Two properties matter and are pinned here — nothing unprintable or
// unknown reaches a prompt, and only the packaged document is trusted as prompt text.

test('the bundled catalog validates and names only real executors', () => {
    const index = loadToolIndex();
    assert.equal(index.sourceCount, 1);
    assert.ok(index.entries.length >= 10);
    const ids = new Set();
    for (const row of index.entries) {
        assert.equal(row.source, 'ops');
        assert.ok(ids.add(row.id).size === ids.size, 'duplicate id ' + row.id);
        assert.ok(FILE_TOOLS.includes(row.executor) || PTC_TOOLS.includes(row.executor), row.executor);
        assert.match(row.id, INDEXED_TOOL_ID);
    }
    assert.ok(index.entries.some(row => row.id === 'inspect'), 'the resident API is catalogued');
});

test('a well-formed document parses in order and keeps its trust tag', () => {
    const rows = parseToolIndex(doc(entry(), entry({ id: 'list', executor: 'glob' })), 'fixture');
    assert.deepEqual(rows.map(row => row.id), ['read', 'list']);
    assert.deepEqual(rows.map(row => row.source), ['ops', 'ops']);
    assert.deepEqual(parseToolIndex(doc(entry()), 'fixture', 'user')[0].source, 'user');
});

test('the id grammar is one exported source', () => {
    for (const good of ['read', 'a1', 'a.b-c_d', 'z'.repeat(64)]) assert.ok(isIndexedToolId(good), good);
    for (const bad of ['Read', '1a', '.a', 'a b', 'z'.repeat(65), '', undefined, 7]) assert.ok(!isIndexedToolId(bad), String(bad));
});

test('structural garbage is refused with the document named', () => {
    for (const [value, pattern] of [[[], /must contain a JSON object/u], [{ version: 2, tools: [] }, /version 1/u], [{ version: 1 }, /tools array/u]])
        assert.throws(() => parseToolIndex(value, 'fixture'), pattern);
});

test('the entry cap is enforced before the map runs', () => {
    const many = Array.from({ length: 257 }, (_, index) => entry({ id: 'id' + index }));
    assert.throws(() => parseToolIndex(doc(...many), 'fixture'), /256-entry limit/u);
});

test('an unknown field is refused instead of ignored', () => {
    assert.throws(() => parseToolIndex(doc(entry({ spawn: 'rm -rf' })), 'fixture'), /unknown fields/u);
});

test('a malformed id is refused', () => {
    assert.throws(() => parseToolIndex(doc(entry({ id: 'Read' })), 'fixture'), /tools\[0\]\.id is invalid/u);
});

test('a duplicate id is refused', () => {
    assert.throws(() => parseToolIndex(doc(entry(), entry()), 'fixture'), /duplicate id read/u);
});

test('unprintable or overlong text is refused', () => {
    const cases = [
        [{ name: 'two\nlines' }, /name must be one line/u],
        [{ name: 'line\u2028separator' }, /name must be one line/u],
        [{ description: 'zero\u200bwidth' }, /description must be one line/u],
        [{ description: 'nul\u0000byte' }, /description must be one line/u],
        [{ name: ' padded' }, /name must be one line/u],
        [{ name: 'n'.repeat(81) }, /name must be one line/u],
        [{ description: 'd'.repeat(97) }, /description must be one line/u],
    ];
    for (const [over, pattern] of cases) assert.throws(() => parseToolIndex(doc(entry(over)), 'fixture'), pattern, JSON.stringify(over));
});

test('CJK and emoji stay printable', () => {
    const rows = parseToolIndex(doc(entry({ name: '读文件 🚀' })), 'fixture');
    assert.equal(rows[0].name, '读文件 🚀');
});

test('an executor that is not a built-in OPS tool is refused', () => {
    for (const executor of ['bash', 'run_code', 'read', 7, undefined])
        assert.throws(() => parseToolIndex(doc(entry({ executor })), 'fixture'), /executor is not a built-in OPS executor/u, String(executor));
});

function withHome(run) {
    const home = fs.mkdtempSync(path.join(process.env.TEMP ?? os.tmpdir(), 'dsh-ops-catalog-'));
    const before = process.env.DSH_HOME;
    process.env.DSH_HOME = home;
    try { run(home); }
    finally {
        if (before === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = before;
        fs.rmSync(home, { recursive: true, force: true });
    }
}

test('a user catalog appends entries without shadowing the package', () => {
    withHome(home => {
        fs.mkdirSync(path.join(home, 'dsh-ops'), { recursive: true });
        fs.writeFileSync(path.join(home, 'dsh-ops', 'extra.json'), JSON.stringify(doc(entry({ id: 'mine', name: 'Mine', executor: 'stat' }))));
        const index = loadToolIndex({ userFile: 'dsh-ops/extra.json' });
        assert.equal(index.sourceCount, 2);
        assert.deepEqual(index.entries.slice(-1).map(row => [row.id, row.source]), [['mine', 'user']]);
        fs.writeFileSync(path.join(home, 'dsh-ops', 'shadow.json'), JSON.stringify(doc(entry({ id: 'inspect' }))));
        assert.throws(() => loadToolIndex({ userFile: 'dsh-ops/shadow.json' }), /cannot shadow OPS entry id inspect/u);
    });
});

test('a broken user catalog degrades only when the caller asks for it', () => {
    withHome(home => {
        fs.writeFileSync(path.join(home, 'bad.json'), '{ not json');
        assert.throws(() => loadToolIndex({ userFile: 'bad.json' }), /user tool index is not valid JSON/u);
        const reasons = [];
        const index = loadToolIndex({ userFile: 'bad.json', onUserError: reason => reasons.push(reason) });
        assert.equal(index.sourceCount, 1);
        assert.equal(reasons.length, 1);
        assert.match(reasons[0], /not valid JSON/u);
    });
});

test('the user path may not leave the DSH home', () => {
    withHome(home => {
        assert.throws(() => loadToolIndex({ userFile: '../outside.json' }), /stay under the DSH home/u);
        assert.ok(!fs.existsSync(path.join(home, '..', 'outside.json')));
    });
});

test('an oversized or non-file document is refused', () => {
    withHome(home => {
        fs.writeFileSync(path.join(home, 'big.json'), 'x'.repeat(256 * 1024 + 1));
        assert.throws(() => loadToolIndex({ userFile: 'big.json' }), /no larger than 256 KiB/u);
        fs.mkdirSync(path.join(home, 'dir.json'));
        assert.throws(() => loadToolIndex({ userFile: 'dir.json' }), /regular JSON file|EISDIR|is not valid JSON/u);
    });
});

test('search ranks by matched terms and clamps the page size', () => {
    const index = loadToolIndex();
    const read = searchToolIndex(index, 'read');
    assert.ok(read.length > 0 && read.every(row => (row.id + row.name + row.description + row.executor).toLowerCase().includes('read')));
    assert.deepEqual(searchToolIndex(index, '   '), []);
    assert.ok(searchToolIndex(index, 'file', 999).length <= 16);
    assert.ok(searchToolIndex(index, 'file', 0).length >= 1);
    // Ties break by id, so the same query always yields the same order.
    const ids = searchToolIndex(index, 'file', 8).map(row => row.id);
    assert.deepEqual(searchToolIndex(index, 'file', 8).map(row => row.id), ids);
});

test('the config key is relative, opt-in and ops-ptc only', () => {
    assert.equal(parsePtcConfig({}).toolIndexFile, undefined);
    assert.equal(parsePtcConfig({ toolIndexFile: 'dsh-ops/tools.json' }).toolIndexFile, 'dsh-ops/tools.json');
    for (const bad of ['C:/x.json', 'C:\\x.json', '/abs.json', '../up.json', 'a/../../b.json', '', ' padded.json', 7])
        assert.throws(() => parsePtcConfig({ toolIndexFile: bad }), /toolIndexFile must/u, String(bad));
    assert.equal(resolveModeConfig({ toolIndexFile: 'a.json' }, 'ops-ptc').toolIndexFile, 'a.json');
    assert.throws(() => resolveModeConfig({ toolIndexFile: 'a.json' }, 'ptc'), /toolIndexFile applies to the ops-ptc row only/u);
    assert.throws(() => resolveModeConfig({ toolIndexFile: 'a.json' }, 'standard'), /toolIndexFile applies to the ops-ptc row only/u);
});

test('the packaged catalog ships with the package', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'));
    assert.ok(pkg.files.includes('catalogs'), 'catalogs/ must be published');
    assert.ok(fs.existsSync(path.join(PACKAGE_ROOT, 'catalogs', 'ops-tools.json')));
});

