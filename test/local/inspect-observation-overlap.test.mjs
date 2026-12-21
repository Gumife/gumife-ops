/** A single-file inspect/stat must not pay its read-before-edit observation on top of the worker call. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as files from '../../lib/execution/files.js';

process.env.DSH_HOME = mkdtempSync(path.join(tmpdir(), 'ops-inspect-overlap-usage-'));

const BINARY = 'E:/deepseek-workspace/dsh-ops-local/runtime/win32-x64/dsh-ops-worker.exe';
const SESSION = { id: 'session-inspect-overlap' };
const POLICY = { mode: 'danger-full-access', workspaceRoot: 'E:/deepseek-workspace' };
const TRIP = 20;
const WORKER_DELAY = 170;

function harness() {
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
    const value = { status: 'completed', complete: true, changed: 0, lineCount: 1, bytes: 2, revision: 'r1', items: [{ line: 1, text: 'x' }] };
    return { done, stdin: { write() {}, end() {} }, terminate() {}, collected: { stdout: { readFrom: () => ({ text: JSON.stringify(value) }) }, stderr: { readFrom: () => ({ text: '' }) } } };
  };
  const ctx = {
    get(name) {
      if (name === 'fs') return fs;
      if (name === 'sandboxPolicy') return { resolve: () => POLICY };
      if (name === 'workingDirectory') return { ensure: async () => 'E:/deepseek-workspace' };
      if (name === 'subprocess') return { spawn };
      return undefined;
    },
    emit(name) { events.push(name); },
  };
  return { ctx, events };
}

for (const tool of ['inspect_local_file', 'stat']) {
  test(`${tool} hides its observation behind the worker call`, async () => {
    const { ctx, events } = harness();
    const exec = { agent: { session: SESSION } };
    const args = { path: 'E:/deepseek-workspace/f0.txt', offset: 1, limit: 10 };
    const value = await files.invoke(ctx, BINARY, tool, args, exec, undefined, {});
    assert.ok(value, 'invoke must settle: ' + JSON.stringify(value));
    const spawnAt = events.indexOf('spawn');
    assert.ok(spawnAt > 0, 'the worker must be started: ' + events.join(','));
    assert.ok(events.slice(0, spawnAt).includes('resolve'), 'the observation is issued before the worker starts: ' + events.join(','));
    const lastStat = events.lastIndexOf('stat');
    assert.ok(lastStat > spawnAt, 'the stat round trip finishes while the worker is running: ' + events.join(','));
    assert.equal(events.filter((name) => name === 'resolve').length, 1, 'one resolve: ' + events.join(','));
    assert.equal(events.filter((name) => name === 'stat').length, 1, 'one stat: ' + events.join(','));
    assert.ok(events.includes('fs/observed'), 'the observation is recorded after the result lands: ' + events.join(','));
    assert.ok(events.lastIndexOf('fs/observed') > lastStat, 'recorded after stat: ' + events.join(','));
  });
}
