// Every `tools.<name>({...})` example in the docs names fields the capability actually
// declares: an example that invents a field teaches a call the preflight rejects. The
// scanner asserts it found calls and parses nested objects, so a broken parser fails
// loudly instead of reporting a clean sweep over nothing.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { PARAMETERS as FILE_PARAMETERS } from '../../lib/capabilities/file.js';
import { DOCUMENT_PARAMETERS } from '../../lib/capabilities/documents.js';
import { PARAMETERS as PTC_PARAMETERS } from '../../lib/capabilities/ptc.js';
import { NATIVE_RESULT_PARAMETERS } from '../../lib/capabilities/result.js';
import { SDK_PARAMETERS } from '../../lib/capabilities/sdk.js';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const DOCS = path.join(ROOT, 'docs');

const SCHEMAS = { ...FILE_PARAMETERS, ...DOCUMENT_PARAMETERS, ...PTC_PARAMETERS, result: NATIVE_RESULT_PARAMETERS, load_sdk: SDK_PARAMETERS };

export function markdownFiles(dir, found = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) markdownFiles(full, found);
        else if (entry.name.endsWith('.md') && !entry.name.startsWith('CHANGELOG')) found.push(full);
    }
    return found;
}

/** Top-level keys of one object literal, ignoring nested objects, arrays and strings. */
export function topLevelKeys(source) {
    let depth = 0;
    let quote = null;
    let escaped = false;
    const keys = [];
    for (let i = 0; i < source.length; i += 1) {
        const char = source[i];
        if (quote) {
            if (escaped) escaped = false;
            else if (char === '\\') escaped = true;
            else if (char === quote) quote = null;
            continue;
        }
        if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
        if (char === '{' || char === '[' || char === '(') { depth += 1; continue; }
        if (char === '}' || char === ']' || char === ')') { depth -= 1; continue; }
        if (depth === 1 && /[A-Za-z_$]/.test(char) && (i === 0 || /[{,\s]/.test(source[i - 1]))) {
            const match = /^([A-Za-z_$][\w$]*)\s*:/u.exec(source.slice(i));
            if (match) keys.push(match[1]);
        }
    }
    return keys;
}

export function callsIn(text) {
    const calls = [];
    const pattern = /tools\.(\w+)\(\s*\{/gu;
    let match;
    while ((match = pattern.exec(text))) {
        const start = match.index + match[0].length - 1;
        let depth = 0;
        let quote = null;
        let escaped = false;
        let end = start;
        for (let i = start; i < text.length; i += 1) {
            const char = text[i];
            if (quote) {
                if (escaped) escaped = false;
                else if (char === '\\') escaped = true;
                else if (char === quote) quote = null;
                continue;
            }
            if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
            if (char === '{') depth += 1;
            if (char === '}') { depth -= 1; if (depth === 0) { end = i; break; } }
        }
        calls.push({ tool: match[1], keys: topLevelKeys(text.slice(start, end + 1)) });
    }
    return calls;
}

test('the scanner reads top-level keys and stops at nesting', () => {
    assert.deepEqual(topLevelKeys('{ a: 1, b: { c: 2 }, d: [1, 2], e: "x, y" }'), ['a', 'b', 'd', 'e']);
});

test('every documented example names only declared fields', () => {
    const calls = [];
    for (const file of markdownFiles(DOCS)) calls.push(...callsIn(readFileSync(file, "utf8")).map(call => ({ ...call, file: path.relative(ROOT, file) })));
    assert.ok(calls.length >= 15, `the scanner found only ${calls.length} calls; a doc sweep over nothing is not a pass`);
    const offenders = [];
    for (const call of calls) {
        const bare = call.tool.startsWith('ops_') ? call.tool.slice(4) : call.tool;
        const schema = SCHEMAS[bare];
        if (!schema) continue;
        const allowed = new Set(Object.keys(schema.properties ?? schema));
        const unknown = call.keys.filter(key => !allowed.has(key));
        if (unknown.length) offenders.push(`${call.file}: tools.${call.tool} names ${unknown.join(", ")}`);
    }
    assert.deepEqual(offenders, [], offenders.join(" | "));
});