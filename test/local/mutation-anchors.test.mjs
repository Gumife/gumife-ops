/** The mutation harness is only useful while its anchors exist.
 *
 * A refactor that moves a line would otherwise turn a mutation into a silent no-op: the harness
 * would mutate nothing, the gate would pass, and it would report 「survived」 for the wrong reason.
 * This test pins every anchor to exactly one occurrence and every target file to existence. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { countAnchor } from '../../scripts/anchor-match.mjs';
import { MUTATIONS } from '../../scripts/mutate-gates.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('every mutation names a file that exists', () => {
    for (const item of MUTATIONS)
        assert.ok(existsSync(path.join(ROOT, item.file)), item.id + ' points at a missing file: ' + item.file);
});

test('every anchor still occurs exactly once', () => {
    for (const item of MUTATIONS) {
        if (item.find === undefined)
            continue;
        const body = readFileSync(path.join(ROOT, item.file), 'utf8');
        assert.equal(countAnchor(body, item.find), 1, item.id + ': the anchor moved or became ambiguous in ' + item.file);
    }
});

test('every mutation runs a command whose entry point exists', () => {
    for (const item of MUTATIONS) {
        const target = item.command[0] === '--test' ? item.command[1] : item.command[0];
        assert.ok(existsSync(path.join(ROOT, target)), item.id + ' runs a missing target: ' + target);
    }
});

test('the ids are unique and each mutation says which gate should catch it', () => {
    const ids = MUTATIONS.map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const item of MUTATIONS)
        assert.ok(typeof item.gate === 'string' && item.gate.length > 0, item.id + ' does not name its gate');
});
