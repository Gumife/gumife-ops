import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toolDefinitions, resolveToolSet } from '../../lib/adapter/dsh/tool-registry.js';

test('the 0.2 shape receives the scope and the captured set unchanged', () => {
  const calls = [];
  const tools = {
    definitions(...args) {
      calls.push(args);
      return [{ name: 'ops_bash' }];
    },
  };
  const scope = { id: 'scope' };
  const toolSet = { id: 'set' };
  assert.deepEqual(toolDefinitions(tools, scope, toolSet), [{ name: 'ops_bash' }]);
  assert.deepEqual(calls, [[scope, toolSet]]);
});

test('the root read passes no arguments on the 0.2 shape', () => {
  const calls = [];
  const tools = { definitions(...args) { calls.push(args); return []; } };
  toolDefinitions(tools);
  assert.deepEqual(calls, [[]]);
});

test('the 0.3 shape answers from getAll and ignores the captured set', () => {
  const calls = [];
  const tools = {
    getAll(scope) { calls.push(scope); return [{ name: 'ops_bash' }, { name: 'read' }]; },
  };
  assert.deepEqual(toolDefinitions(tools, 'agent', { id: 'set' }).map((d) => d.name), ['ops_bash', 'read']);
  assert.deepEqual(calls, ['agent']);
});

test('a registry with neither method answers with an empty list', () => {
  assert.deepEqual(toolDefinitions({}, 'scope'), []);
  assert.deepEqual(toolDefinitions(undefined), []);
});

test('a throwing registry still throws, as it did before the adapter', () => {
  assert.throws(() => toolDefinitions({ definitions() { throw new Error('gone'); } }), /gone/u);
  assert.throws(() => toolDefinitions({ getAll() { throw new Error('gone'); } }), /gone/u);
});

test('the 0.2 capture disposes the live set', async () => {
  let disposed = 0;
  const toolSet = { dispose() { disposed += 1; } };
  const tools = {
    resolve(request) { return toolSet; },
    definitions(scope, set) { assert.equal(set, toolSet); return [{ name: 'ops_bash' }]; },
  };
  const captured = await resolveToolSet(tools, { agent: 'agent' });
  assert.deepEqual(captured.definitions.map((d) => d.name), ['ops_bash']);
  assert.equal(captured.captured, true);
  captured.dispose();
  assert.equal(disposed, 1);
});

test('without resolve the capture degrades to the scope view', async () => {
  const tools = { getAll(scope) { assert.equal(scope, 'agent'); return [{ name: 'read' }]; } };
  const captured = await resolveToolSet(tools, { agent: 'agent' });
  assert.deepEqual(captured.definitions.map((d) => d.name), ['read']);
  assert.equal(captured.captured, false);
  captured.dispose();
});
