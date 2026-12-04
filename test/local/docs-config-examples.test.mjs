// Static gate: the YAML configuration examples in the docs are keys the real
// resolvers accept. A reader copies an example; one misspelled key rejects the
// whole section at load, and reading the prose cannot reveal it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDeliveryGateConfig } from '../../lib/delivery-gate/config.js';
import { resolveConfig } from '../../lib/config.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

function yamlBlocks(file) {
  const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/);
  const blocks = [];
  let current = null;
  for (const line of lines) {
    if (/^\s*```ya?ml\s*$/u.test(line)) { current = []; continue; }
    if (current !== null && /^\s*```/u.test(line)) { blocks.push(current); current = null; continue; }
    if (current !== null) current.push(line);
  }
  return blocks;
}

function childKeys(lines, header, baseIndent) {
  const keys = [];
  let inside = false;
  for (const raw of lines) {
    const text = raw.trim();
    if (text === '' || text.startsWith('#')) continue;
    const indent = raw.length - raw.trimStart().length;
    if (!inside) { if (indent === baseIndent && text === header) inside = true; continue; }
    if (indent <= baseIndent) break;
    if (indent === baseIndent + 2) {
      const match = /^([A-Za-z][A-Za-z0-9_-]*):/u.exec(text);
      if (match) keys.push(match[1]);
    }
  }
  return keys;
}

const SAMPLES = {
  enabled: true, scripts: ['verify.sh'], shell: '/bin/bash',
  maxRounds: 1, timeoutMs: 1000, minGapMs: 1, tailChars: 10,
};

function acceptedKeys() {
  const source = fs.readFileSync(path.join(ROOT, 'lib/delivery-gate/config.js'), 'utf8');
  const match = /const ACCEPTED_KEYS = \[([^\]]+)\]/u.exec(source);
  assert.ok(match, 'ACCEPTED_KEYS not found in lib/delivery-gate/config.js');
  return match[1].split(',').map(part => part.trim().replace(/^['"]|['"]$/gu, '')).filter(Boolean);
}

let pass = 0;
let fail = 0;
function check(label, fn) {
  try { fn(); pass += 1; console.log(`PASS ${label}`); }
  catch (error) { fail += 1; console.log(`FAIL ${label}: ${error.message}`); }
}

const docs = ['docs/delivery-gate.md', 'docs/delivery-gate.zh.md'];
const gateKeys = docs.map(file => childKeys(yamlBlocks(file).flat(), 'delivery-gate:', 2));

check('both delivery-gate docs carry an example block', () => {
  for (const keys of gateKeys) assert.ok(keys.length > 0, 'no delivery-gate block found');
});

check('every example key is one the resolver accepts', () => {
  const allowed = acceptedKeys();
  for (const keys of gateKeys) {
    for (const key of keys) assert.ok(allowed.includes(key), `${key} is not in ACCEPTED_KEYS`);
  }
});

check('the example covers every accepted key', () => {
  const allowed = acceptedKeys();
  for (const keys of gateKeys) {
    for (const key of allowed) assert.ok(keys.includes(key), `ACCEPTED_KEYS member ${key} is not in the example`);
  }
});

check('the resolver loads the example key by key', () => {
  for (const keys of gateKeys) {
    for (const key of keys) {
      const resolved = resolveDeliveryGateConfig({ enabled: true, [key]: SAMPLES[key] });
      assert.ok(resolved && typeof resolved === 'object', `${key} did not resolve`);
    }
  }
});

check('a misspelled key is rejected, so the gate has teeth', () => {
  assert.throws(() => resolveDeliveryGateConfig({ enabled: true, maxRound: 2 }), /unknown .*key/u);
});

const guardKeys = ['docs/download-guard.md', 'docs/download-guard.zh.md']
  .map(file => childKeys(yamlBlocks(file).flat(), 'downloadGuard:', 4));

check('the download-guard example uses only template and shell', () => {
  for (const keys of guardKeys) {
    assert.ok(keys.length > 0, 'no downloadGuard block found');
    for (const key of keys) assert.ok(['template', 'shell'].includes(key), `${key} is not accepted`);
  }
});

check('the resolver loads the download-guard example', () => {
  const config = resolveConfig({
    downloadGuard: { template: 'my-downloader --output {file} -- {url}', shell: 'bash' },
  });
  assert.deepEqual(config.downloadGuard, { template: 'my-downloader --output {file} -- {url}', shell: 'bash' });
});

check('a misspelled download-guard key is rejected', () => {
  assert.throws(() => resolveConfig({ downloadGuard: { templ: 'x {url}' } }), /unknown key/u);
});

console.log(`summary pass=${pass} fail=${fail}`);
if (fail > 0) process.exit(1);