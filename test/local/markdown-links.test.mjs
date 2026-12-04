// Static gate: every relative link in the shipped markdown resolves on disk.
// Dead links are the one documentation defect a reader hits immediately, and they
// cannot be caught by reading the prose — only by resolving the target.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

const LINK = /\[[^\]]*\]\(([^)\s]+)\)/gu;
// Syntax sketches such as `result-cache reclaim [--apply]` are not links.
const SKETCH = /[|<>{}*$\\]/u;

// Prose that quotes a link inside code (to explain a gate, for instance) renders as
// text, not as a link; strip fenced blocks and inline code before scanning.
export function stripCode(text) {
  return text
    .replace(/^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$/gmu, '')
    .replace(/`[^`\n]*`/gu, '');
}

export function deadLinks(files, readFile, exists) {
  const dead = [];
  for (const file of files) {
    const text = stripCode(readFile(file));
    LINK.lastIndex = 0;
    let match;
    while ((match = LINK.exec(text)) !== null) {
      let target = match[1];
      if (/^(https?:|mailto:|#|data:)/u.test(target)) continue;
      target = target.split('#')[0];
      if (target === '') continue;
      if (SKETCH.test(target)) continue;
      let decoded = target;
      try { decoded = decodeURI(target); } catch { /* keep raw */ }
      const abs = path.resolve(path.dirname(file), decoded);
      if (!exists(abs)) dead.push(`${path.relative(ROOT, file)} -> ${target}`);
    }
  }
  return dead;
}

function shippedMarkdown() {
  const files = [path.join(ROOT, 'README.md'), path.join(ROOT, 'README.en.md'), path.join(ROOT, 'FORK-NOTES.md')];
  const docs = path.join(ROOT, 'docs');
  for (const name of fs.readdirSync(docs)) {
    if (name.endsWith('.md') && !name.includes('.bak-')) files.push(path.join(docs, name));
  }
  return files.filter(file => fs.existsSync(file));
}

let pass = 0;
let fail = 0;
function check(label, fn) {
  try { fn(); pass += 1; console.log(`PASS ${label}`); }
  catch (error) { fail += 1; console.log(`FAIL ${label}: ${error.message}`); }
}

const files = shippedMarkdown();
const dead = deadLinks(files, file => fs.readFileSync(file, 'utf8'), file => fs.existsSync(file));

check('the shipped markdown set is not empty', () => {
  assert.ok(files.length > 50, `only ${files.length} markdown files`);
});

check('every relative link resolves', () => {
  assert.deepEqual(dead, [], `dead links:\n  ${dead.join('\n  ')}`);
});

check('a broken target is reported', () => {
  const found = deadLinks(['/repo/docs/a.md'], () => '[x](missing.md)', () => false);
  assert.equal(found.length, 1);
  assert.ok(found[0].endsWith('-> missing.md'), found[0]);
});

check('an external reference is not a link target', () => {
  const found = deadLinks(['/repo/a.md'], () => '[x](https://example.com/a) [y](mailto:a@b) [z](#frag) [w](data:text/plain,x)', () => false);
  assert.deepEqual(found, []);
});

check('a fragment is stripped before resolving', () => {
  const seen = [];
  deadLinks(['/repo/docs/a.md'], () => '[x](b.md#section)', abs => { seen.push(abs); return true; });
  assert.deepEqual(seen.map(abs => abs.split(/[\\/]/u).pop()), ['b.md']);
});

check('a link quoted inside code is not a link', () => {
  const found = deadLinks(['/repo/a.md'], () => 'Use `[x](gone.md)` and\n\n```md\n[y](also-gone.md)\n```\n', () => false);
  assert.deepEqual(found, []);
});

check('a real link beside a code quote is still caught', () => {
  const found = deadLinks(['/repo/a.md'], () => 'See [x](gone.md) and `[y](fine.md)`', () => false);
  assert.equal(found.length, 1);
  assert.ok(found[0].endsWith('-> gone.md'), found[0]);
});

check('a command sketch is not treated as a link', () => {
  const found = deadLinks(['/repo/a.md'], () => '[x](reclaim [--apply]) [y](<id>) [z](a|b)', () => false);
  assert.deepEqual(found, []);
});

console.log(`summary pass=${pass} fail=${fail}`);
if (fail > 0) process.exit(1);