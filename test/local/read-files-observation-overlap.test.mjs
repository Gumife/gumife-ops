/** A batch read must not pay its read-before-edit observations on top of the worker call.
 *
 * Every observed file costs two host round trips (resolve + stat) and the host serves those one
 * at a time. Before the overlap the round trips were awaited ahead of the spawn, so each added
 * file lengthened the call by its own pair; now they are issued first and awaited after the
 * result landed, so they hide behind the worker. The test also pins the ordering: an observation
 * has to start before the worker does, or a concurrent change would record the newer version.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as files from '../../lib/execution/files.js';

// Derived from this file, never from a machine path.
const REPO_ROOT = path.resolve(new URL('../../', import.meta.url).pathname.replace(/^\//, ''));
const WORKSPACE_ROOT = path.dirname(REPO_ROOT);


// The real file-tool path records usage, and `recordUsage` reads the home at call time: without a
// home of its own this test appends a fake session to the operator's ledger on every suite run
// (measured: +1 row per run).
process.env.DSH_HOME = mkdtempSync(path.join(tmpdir(), 'ops-overlap-usage-'));

const BINARY = REPO_ROOT + '/runtime/win32-x64/dsh-ops-worker.exe';
const SESSION = { id: 'session-overlap' };
const POLICY = { mode: 'danger-full-access', workspaceRoot: WORKSPACE_ROOT };
const TRIP = 20;
const WORKER_DELAY = 170;

function harness(items) {
  const events = [];
  let tail = Promise.resolve();
  const request = (name) => {
    events.push(name);
    const step = tail.then(() => new Promise((resolve) => setTimeout(resolve, TRIP)));
    tail = step;
    return step;
  };
  const fs = {
    async resolve(file) { await request('resolve'); return file; },
    async stat() { await request('stat'); return { type: 'file', version: 'v1' }; },
  };
  const spawn = () => {
    events.push('spawn');
    const done = new Promise((resolve) => setTimeout(() => resolve({ exitCode: 0, signal: null }), WORKER_DELAY));
    const value = { status: 'completed', complete: true, changed: 0, total: items, items: Array.from({ length: items }, (_, index) => ({ path: WORKSPACE_ROOT + '/f' + index + '.txt', line: 1, text: 'x', status: 'completed' })) };
    return { done, stdin: { write() {}, end() {} }, terminate() {}, collected: { stdout: { readFrom: () => ({ text: JSON.stringify(value) }) }, stderr: { readFrom: () => ({ text: '' }) } } };
  };
  const ctx = {
    get(name) {
      if (name === 'fs') return fs;
      if (name === 'sandboxPolicy') return { resolve: () => POLICY };
      if (name === 'workingDirectory') return { ensure: async () => WORKSPACE_ROOT };
      if (name === 'subprocess') return { spawn };
      return undefined;
    },
    emit() {},
  };
  const exec = { agent: { session: SESSION } };
  const args = { files: Array.from({ length: items }, (_, index) => ({ path: WORKSPACE_ROOT + '/f' + index + '.txt' })) };
  return { ctx, exec, args, events };
}

test('a batch read hides its observations behind the worker call', async () => {
  const items = 4;
  const { ctx, exec, args, events } = harness(items);
  const value = await files.invoke(ctx, BINARY, 'read_files', args, exec, undefined, {});
  assert.ok(value, 'invoke must settle: ' + JSON.stringify(value));
  const spawnAt = events.indexOf('spawn');
  assert.ok(spawnAt > 0, 'the worker must be started: ' + events.join(','));
  // Issued before the read: a concurrent change still records the older version.
  assert.ok(events.slice(0, spawnAt).includes('resolve'), 'observations must be issued before the worker starts: ' + events.join(','));
  // Awaited after the result: the fs round trips finish while the worker is still running. When they
  // are awaited up front instead, every stat lands before the spawn and the two costs simply add up.
  const lastStat = events.lastIndexOf('stat');
  assert.ok(lastStat > spawnAt, 'the fs round trips finished before the worker started, so they were serialised ahead of it: ' + events.join(','));
  assert.equal(events.filter((name) => name === 'resolve').length, items, 'every file needs one resolve: ' + events.join(','));
  assert.equal(events.filter((name) => name === 'stat').length, items, 'every file needs one stat: ' + events.join(','));
});