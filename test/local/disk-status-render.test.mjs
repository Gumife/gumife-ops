import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DISK_STATUS_SCHEMA, diskStatus, renderDiskStatus } from '../../lib/disk/status.js';

const row = (over) => ({
    id: 'R1', name: 'niubash-execution-copies', category: 'renewable', owner: 'dsh-ops',
    action: 'renewable', cleanupEntry: null, description: 'd', paths: [], samples: [],
    bytes: 1024, files: 3, count: 1, ageMs: 60_000, reclaimableBytes: 0,
    reclaimBlocked: null, truncated: false, skippedCount: 0, skipped: [],
    ...over,
});

const report = (rows, over = {}) => ({
    schema: DISK_STATUS_SCHEMA,
    generatedAt: '2026-12-02T00:00:00.000Z',
    platform: 'win32',
    home: 'H', tempRoot: 'T', workspace: 'W',
    config: { status: { includeRepository: false, maxEntries: 5000 }, retention: { enabled: false, maxAgeDays: 7, maxBytes: 0 } },
    resources: rows,
    totals: { resources: rows.length, bytes: 1024, files: 3, count: 1, reclaimableBytes: 0, byCategory: { renewable: 1024, diagnostic: 0, 'user-artifact': 0, 'host-owned': 0 } },
    notes: ['read-only: disk status creates, deletes and renames nothing'],
    ...over,
});

test('an untruncated report never claims a lower bound', () => {
    const text = renderDiskStatus(report([row()]));
    assert.ok(!text.includes('truncated:'), 'no truncation line when nothing hit the cap');
    assert.ok(text.includes('totals: 1.0 kB in 3 files across 1 items; reclaimable now: 0 B'), text);
});

test('a truncated row is named with the cap that stopped it', () => {
    const text = renderDiskStatus(report([row({ truncated: true, count: 1, files: 4783, bytes: 247936444 })]));
    assert.ok(text.includes('truncated: 1 resource(s) hit maxEntries=5000'), text);
    assert.ok(text.includes('their bytes, files and counts are lower bounds'), 'the reader is told these are not totals');
    assert.ok(text.includes('Raise status.maxEntries to widen the walk.'), 'and how to lift it');
});

test('the cap named in the line is the configured one, not a constant', () => {
    const base = report([row({ truncated: true })], { config: { status: { includeRepository: false, maxEntries: 123 }, retention: { enabled: false, maxAgeDays: 7, maxBytes: 0 } } });
    assert.ok(renderDiskStatus(base).includes('hit maxEntries=123'), 'reads config.status.maxEntries');
});

test('only rows that were actually walked count, and empty rows stay silent', () => {
    const text = renderDiskStatus(report([
        row({ id: 'R1', truncated: true }),
        row({ id: 'R2', truncated: true }),
        row({ id: 'R3', truncated: true, count: 0, files: 0, bytes: 0 }),
    ]));
    assert.ok(text.includes('truncated: 2 resource(s)'), 'a zero-count row cannot understate a size');
});

test('rendering is pure: the report object comes back unchanged', () => {
    const value = report([row({ truncated: true })]);
    const before = JSON.stringify(value);
    renderDiskStatus(value);
    assert.equal(JSON.stringify(value), before);
});

test('a real walk over a small cap reports truncated and says so in the notes', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'dsh-disk-render-'));
    for (let index = 0; index < 6; index += 1) {
        const dir = path.join(tmp, 'dsh-ops-niu-exec-' + 'aaaaa' + String(index));
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, 'payload.bin'), 'x'.repeat(32));
    }
    const value = diskStatus({
        home: tmp, tempRoot: tmp, workspace: tmp, bashFile: path.join(tmp, 'absent-bash'),
        config: { status: { includeRepository: false, maxEntries: 2 }, retention: { enabled: false, maxAgeDays: 7, maxBytes: 0 } },
        now: () => Date.parse('2026-12-02T00:00:00.000Z'),
    });
    assert.equal(value.schema, DISK_STATUS_SCHEMA);
    assert.ok(value.notes.some((note) => note.includes('lower bounds')), 'the report itself carries the rule');
    assert.ok(value.resources.some((entry) => entry.truncated === true), 'a cap of 2 over 6 directories must truncate');
    const text = renderDiskStatus(value);
    assert.ok(text.includes('truncated: '), text);
});
test('entries the walk passed over are named with the reasons it recorded', () => {
    const text = renderDiskStatus(report([row({
        skippedCount: 5,
        skipped: [{ path: 'a', reason: 'entry-budget', code: null }, { path: 'b', reason: 'depth-budget', code: null }, { path: 'c', reason: 'depth-budget', code: null }],
    })]));
    assert.ok(text.includes('skipped: 5 entries across 1 resource'), text);
    assert.ok(text.includes('entry-budget=1 depth-budget=2'), 'the reasons are what the count cannot tell you');
    assert.ok(text.includes('their bytes are a lower bound'), text);
    assert.ok(text.includes('the sample list is capped'), 'an undercounted reason says so instead of looking complete');
});

test('a report that passed nothing over says nothing about skipping', () => {
    const text = renderDiskStatus(report([row()]));
    assert.equal(text.includes('skipped:'), false, text);
});
