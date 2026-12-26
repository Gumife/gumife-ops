/** Golden samples for the native worker surface.
 *
 * Every case is a frame in, a frame out, with the volatile parts normalised: the fixture root
 * becomes <root>, every observed revision becomes <sha>, requestId becomes <req>, and clock
 * readings become 0. What is left is the part a refactor is not allowed to change.
 *
 * Regenerate with DSH_OPS_UPDATE_GOLDEN=1 node --test test/local/golden-surfaces.test.mjs
 * Every regeneration is a review event: the diff is the contract change. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { payloadTempBase } from './payload-temp.mjs';
import { WORKER_OUTPUT_BYTES } from '../../lib/execution/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKER = path.join(ROOT, 'runtime', process.platform + '-' + process.arch, process.platform === 'win32' ? 'dsh-ops-worker.exe' : 'dsh-ops-worker');
const GOLDEN_DIR = path.join(ROOT, 'test', 'fixtures', 'golden');
const UPDATE = process.env.DSH_OPS_UPDATE_GOLDEN === '1';
const usable = existsSync(WORKER) && process.platform === 'win32';

/** Fixture tree every case starts from. Same bytes on every run, so goldens can be compared. */
function fixture() {
    const root = mkdtempSync(path.join(goldenBase(), 'dsh-ops-golden-'));
    mkdirSync(path.join(root, 'sub'), { recursive: true });
    writeFileSync(path.join(root, 'a.txt'), 'alpha\nbeta\ngamma\n');
    writeFileSync(path.join(root, 'sub', 'b.txt'), 'beta in sub\n');
    writeFileSync(path.join(root, 'table.csv'), 'name,score\na,1\nb,2\n');
    return root;
}

/** The worker has to write these samples itself, so the worker decides where the fixture may live. */
function goldenBase() {
    return payloadTempBase((directory) => {
        const outcome = spawnSync(WORKER, [], { input: frame(directory, 'write_file', { path: path.join(directory, 'probe.txt'), content: 'probe\n', expectedRevision: 'absent' }), encoding: 'utf8' });
        if (outcome.status !== 0)
            return false;
        try {
            return JSON.parse(outcome.stdout).status === 'completed';
        }
        catch {
            // A frame the payload could not parse is not proof of a writable directory.
            return false;
        }
    }, 'golden');
}

function frame(root, tool, args, readOnly = false) {
    return JSON.stringify({
        version: 1,
        requestId: 'golden-' + tool,
        component: 'file',
        budget: { timeoutMs: 10000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root, scope: 'golden', tool, args, read_only: readOnly, deny_roots: [], deny_credential_names: true },
    });
}

function run(root, tool, args, readOnly = false) {
    const outcome = spawnSync(WORKER, [], { input: frame(root, tool, args, readOnly), encoding: 'utf8' });
    assert.equal(outcome.status, 0, tool + ' exited ' + outcome.status + ': ' + (outcome.stderr || '').slice(0, 300));
    return JSON.parse(outcome.stdout);
}

const HEX64 = /^[0-9a-f]{64}$/u;

/** Strip exactly the parts that differ between two honest runs. Nothing else. */
function normalise(value, root) {
    if (typeof value === 'string') {
        if (HEX64.test(value))
            return '<sha>';
        return value.split(root).join('<root>').split(root.replace(/\\/g, '/')).join('<root>');
    }
    if (Array.isArray(value))
        return value.map((item) => normalise(item, root));
    if (value && typeof value === 'object') {
        const out = {};
        for (const key of Object.keys(value).sort()) {
            if (key === 'requestId')
                out[key] = '<req>';
            else if (key === 'modifiedMs' || key === 'idleMs' || key === 'durationMs' || key === 'at')
                out[key] = 0;
            else
                out[key] = normalise(value[key], root);
        }
        return out;
    }
    return value;
}

const cases = [
    ['stat-file', (root) => [['stat', { path: path.join(root, 'a.txt') }]]],
    ['stat-missing', (root) => [['stat', { path: path.join(root, 'gone.txt') }]]],
    ['read-file', (root) => [['inspect_local_file', { path: path.join(root, 'a.txt') }]]],
    ['read-past-end', (root) => [['inspect_local_file', { path: path.join(root, 'a.txt'), offset: 100, limit: 5 }]]],
    ['grep-hit', (root) => [['grep', { pattern: 'beta', path: root }]]],
    ['grep-bad-regex', (root) => [['grep', { pattern: '([', path: root }]]],
    ['glob-txt', (root) => [['glob', { pattern: ['**/*.txt'], path: root }]]],
    ['read-table-csv', (root) => [['read_table', { path: path.join(root, 'table.csv') }]]],
    ['write-create', (root) => [['write_file', { path: path.join(root, 'new.txt'), content: 'hello\n', expectedRevision: 'absent' }]]],
    ['write-revision-conflict', (root) => [['write_file', { path: path.join(root, 'a.txt'), content: 'x\n', expectedRevision: 'absent' }]]],
    ['edit-oldtext', (root) => {
        const stat = run(root, 'stat', { path: path.join(root, 'a.txt') });
        return [['edit_file', { path: path.join(root, 'a.txt'), expectedRevision: stat.revision, edits: [{ oldText: 'alpha', newText: 'ALPHA' }] }]];
    }],
    ['read-limit-zero', (root) => [['inspect_local_file', { path: path.join(root, 'a.txt'), limit: 0 }]]],
    ['read-limit-over', (root) => [['inspect_local_file', { path: path.join(root, 'a.txt'), limit: 10001 }]]],
    ['read-bad-view', (root) => [['inspect_local_file', { path: path.join(root, 'a.txt'), view: 'binary' }]]],
    ['read-unknown-field', (root) => [['inspect_local_file', { path: path.join(root, 'a.txt'), bogusKey: 1 }]]],
    ['glob-limit-zero', (root) => [['glob', { pattern: ['**/*.txt'], path: root, limit: 0 }]]],
    ['write-onto-directory', (root) => [['write_file', { path: path.join(root, 'sub'), content: 'x\n', expectedRevision: 'absent' }]]],
    ['edit-overlapping', (root) => {
        const stat = run(root, 'stat', { path: path.join(root, 'a.txt') });
        return [['edit_file', { path: path.join(root, 'a.txt'), expectedRevision: stat.revision, edits: [{ oldText: 'alpha', newText: 'X' }, { oldText: 'lpha', newText: 'Y' }] }]];
    }],
    ['remove-missing', (root) => {
        const stat = run(root, 'stat', { path: path.join(root, 'gone.txt') });
        return [['remove', { path: path.join(root, 'gone.txt'), expectedRevision: stat.revision }]];
    }],
];

test('golden samples match the worker surface', { skip: !usable }, () => {
    if (!existsSync(GOLDEN_DIR))
        mkdirSync(GOLDEN_DIR, { recursive: true });
    const seen = new Set();
    for (const [name, prepare] of cases) {
        const root = fixture();
        const steps = prepare(root);
        const outputs = steps.map(([tool, args]) => normalise(run(root, tool, args), root));
        const value = outputs.length === 1 ? outputs[0] : outputs;
        const file = path.join(GOLDEN_DIR, name + '.json');
        seen.add(name + '.json');
        if (UPDATE) {
            writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
            continue;
        }
        assert.ok(existsSync(file), 'missing golden ' + name + '.json; regenerate with DSH_OPS_UPDATE_GOLDEN=1');
        assert.deepEqual(value, JSON.parse(readFileSync(file, 'utf8')), 'golden drift in ' + name);
    }
    if (!UPDATE)
        assert.deepEqual(readdirSync(GOLDEN_DIR).filter((f) => f.endsWith('.json')).sort(), [...seen].sort(), 'golden files without a case');
});
