// Shipped prose is an instruction: an example that calls something the product refuses
// is a bug, and this one survived a fix to the same claim in the tool descriptions. The
// gate is textual on purpose - it reads the docs the way a reader does.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const DOCS = path.join(ROOT, 'docs');

function markdownFiles(dir) {
    const found = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) found.push(...markdownFiles(full));
        // The changelog records what was wrong, so quoting the broken call is its job:
        // scanning it would flag the very entry that documents this fix.
        else if (entry.name.endsWith('.md') && !entry.name.startsWith('CHANGELOG')) found.push(full);
    }
    return found;
}

test('no document pages a detailsRef, which is a job id', () => {
    const offenders = [];
    for (const file of markdownFiles(DOCS)) {
        const text = readFileSync(file, 'utf8');
        // A page/release call whose id comes from detailsRef, in any quoting style.
        const pattern = /action:\s*["'](?:page|release)["'][\s\S]{0,200}?detailsRef/u;
        if (pattern.test(text)) offenders.push(path.relative(ROOT, file));
    }
    assert.deepEqual(offenders, [], `these documents page a job id: ${offenders.join(", ")}`);
});

test('the ops_result example names the observation it can actually page', () => {
    const text = readFileSync(path.join(DOCS, 'native-ptc.md'), 'utf8');
    assert.match(text, /detailsRef` is a job id, not an observation/u);
    assert.match(text, /reference\.refId/u);
});