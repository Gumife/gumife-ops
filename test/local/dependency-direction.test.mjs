// The dependency direction is the boundary rule this codebase can enforce cheaply and honestly.
// It is deliberately narrower than "no two areas import each other": measured 2026-12-19, area
// pairs are mutually dependent in 14 places because the layering lives at module level, not at
// directory level. What must hold instead: the kernel never reaches into a feature, a module
// imported more than twenty times is kernel, and the graph stays acyclic.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const LIB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'lib');
const KERNEL = [
    'paths.js', 'policy.js', 'config.js', 'disk-config.js', 'execution/protocol.js',
    'shells/types.js', 'capabilities/registry.js', 'publication/publication-ledger.js',
];
const KERNEL_SET = new Set(KERNEL);
/** The kernel reached into `disk/ownership.js` until the disk schema moved to `disk-config.js`; nothing may be added back. */
const ALLOWED_KERNEL_EDGES = new Set();

function modules() {
    const out = [];
    const walk = (dir) => {
        for (const entry of readdirSync(dir)) {
            const full = path.join(dir, entry);
            if (statSync(full).isDirectory()) walk(full);
            else if (entry.endsWith('.js')) out.push(full);
        }
    };
    walk(LIB);
    return out;
}
const rel = (abs) => path.relative(LIB, abs).split(path.sep).join('/');
const area = (abs) => { const parts = rel(abs).split('/'); return parts.length > 1 ? parts[0] : '(root)'; };

function specifiers(file) {
    const source = readFileSync(file, 'utf8');
    return [...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
}
function resolve(from, spec) {
    if (!spec.startsWith('.')) return null;
    const base = path.resolve(path.dirname(from), spec);
    for (const candidate of [base, base + '.js', path.join(base, 'index.js')]) {
        try { if (statSync(candidate).isFile()) return candidate; } catch { /* next */ }
    }
    return null;
}
const graph = new Map();
for (const file of modules()) {
    const targets = new Set();
    for (const spec of specifiers(file)) { const hit = resolve(file, spec); if (hit) targets.add(hit); }
    graph.set(file, targets);
}

test('a kernel module imports only the kernel or root helpers', () => {
    const violations = [];
    for (const file of graph.keys()) {
        const name = rel(file);
        if (!KERNEL_SET.has(name)) continue;
        for (const target of graph.get(file)) {
            const targetName = rel(target);
            // Its own area is fine (capabilities/registry.js builds the capabilities catalogue), and
            // so are the root helpers; what must not happen is a kernel module pulling a *different* area.
            if (KERNEL_SET.has(targetName) || area(target) === '(root)' || area(target) === area(file)) continue;
            violations.push(name + ' -> ' + targetName);
        }
    }
    const unexpected = violations.filter((edge) => !ALLOWED_KERNEL_EDGES.has(edge));
    assert.deepEqual(unexpected, [], 'a kernel module reached into a feature area: ' + unexpected.join(', '));
    assert.equal(violations.length, ALLOWED_KERNEL_EDGES.size, 'the kernel-edge debt changed; update the allowlist to match');
});

test('a module imported more than twenty times is kernel', () => {
    const fanIn = new Map();
    for (const targets of graph.values()) for (const target of targets) fanIn.set(target, (fanIn.get(target) || 0) + 1);
    const overloaded = [...fanIn.entries()]
        .filter(([file, count]) => count > 20 && !KERNEL_SET.has(rel(file)))
        .map(([file, count]) => rel(file) + ' (' + count + ')');
    assert.deepEqual(overloaded, [], 'a feature module became a kernel-sized hub: ' + overloaded.join(', '));
});

test('the module graph has no cycle', () => {
    const seen = new Map(); const low = new Map(); const onStack = new Set(); const stack = []; let counter = 0; const cycles = [];
    const strong = (node) => {
        seen.set(node, counter); low.set(node, counter); counter += 1; stack.push(node); onStack.add(node);
        for (const next of graph.get(node) || []) {
            if (!seen.has(next)) { strong(next); low.set(node, Math.min(low.get(node), low.get(next))); }
            else if (onStack.has(next)) low.set(node, Math.min(low.get(node), seen.get(next)));
        }
        if (low.get(node) === seen.get(node)) {
            const component = []; let current;
            do { current = stack.pop(); onStack.delete(current); component.push(current); } while (current !== node);
            if (component.length > 1) cycles.push(component.map(rel));
        }
    };
    for (const node of graph.keys()) if (!seen.has(node)) strong(node);
    assert.deepEqual(cycles, [], 'the module graph gained a cycle: ' + JSON.stringify(cycles.slice(0, 3)));
});