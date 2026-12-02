import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A hint that tells the operator to run a deleting command is a promise about that command's own
// guard rails. `dsh-ops result-cache reclaim --apply` grew the `--all-hosts-stopped` assertion,
// but the status branch kept printing the old line: an operator who copied it was refused instead
// of reclaiming anything. Behavioural tests cannot see this - the behaviour was right, only the
// sentence describing it had gone stale. This gate reads the copyable lines and requires the
// assertion in every one that tells someone to run a deleting command.

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = join(ROOT, 'lib', 'cli');
const BIN = join(ROOT, 'bin');
const DOCS = join(ROOT, 'docs');

const walk = (dir, out = []) => {
    for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) walk(path, out);
        else if (/\.(?:js|mjs)$/u.test(entry)) out.push(path);
    }
    return out;
};

const DELETES = /--(?:apply|yes)\b/u;
const NAMES = /dsh-ops\s+\S+\s+reclaim\b/u;
const ASSERTION = /all-hosts-stopped/u;
// A syntax sketch (`status|reclaim [--apply]`) names a capability; only a copyable line is a promise.
const SKETCH_TIGHT = /[|\[\]<>\u2026]/u;

const lines = (text) => text.split(/\r?\n/u);

/** Lines that tell the operator to run a deleting dsh-ops command, as written. */
const deletingHints = (text) => lines(text)
    .filter((line) => NAMES.test(line) && DELETES.test(line) && !SKETCH_TIGHT.test(line));

const missing = (label, hints) => hints.filter((line) => !ASSERTION.test(line)).map((line) => label + ': ' + line.trim());

test('every deleting hint in lib/cli and bin names the stopping assertion', () => {
    const files = [...walk(CLI), ...walk(BIN)];
    const hits = [];
    const bad = [];
    for (const file of files) {
        const hints = deletingHints(readFileSync(file, 'utf8'));
        hits.push(...hints);
        bad.push(...missing(file.slice(ROOT.length), hints));
    }
    assert.equal(bad.length, 0, 'a hint tells the operator to run a deleting command without the assertion:\n  ' + bad.join('\n  '));
    assert.ok(hits.length >= 2, 'expected the CLI deleting hints; the scanner saw ' + hits.length);
    assert.ok(hits.some((line) => line.includes('cache reclaim --yes --all-hosts-stopped')), 'the cache preview hint must be among them');
});

test('the result-cache status branch names the assertion', () => {
    const text = readFileSync(join(CLI, 'result-cache.js'), 'utf8');
    const hints = lines(text).filter((line) => line.includes('result-cache reclaim'));
    assert.ok(hints.length > 0, 'expected the result-cache hints');
    for (const hint of hints) {
        if (!DELETES.test(hint)) continue;
        if (SKETCH_TIGHT.test(hint)) continue;
        assert.match(hint, ASSERTION, 'this hint omits the stopping assertion: ' + hint.trim());
    }
});

test('every copyable deleting command in docs names the assertion', () => {
    const files = readdirSync(DOCS)
        .filter((name) => name.endsWith('.md') && !name.includes('.bak-'))
        .map((name) => join(DOCS, name));
    const hits = [];
    const bad = [];
    for (const file of files) {
        const commands = lines(readFileSync(file, 'utf8'))
            .filter((line) => /^\s*[-*]?\s*`?dsh-ops\s/u.test(line) || /`dsh-ops\s/u.test(line));
        const hints = deletingHints(commands.join('\n'));
        hits.push(...hints);
        bad.push(...missing(file.slice(ROOT.length), hints));
    }
    assert.equal(bad.length, 0, 'a documented command omits the stopping assertion:\n  ' + bad.join('\n  '));
    assert.ok(hits.length >= 3, 'expected several documented deleting commands; the scanner saw ' + hits.length);
});

test('the scanner sees the sketches it must not police', () => {
    assert.equal(deletingHints('`dsh-ops cache status|reclaim [--apply]` reports it').length, 0);
    assert.equal(deletingHints('dsh-ops cache status').length, 0);
    assert.equal(deletingHints('run `dsh-ops cache reclaim --yes --all-hosts-stopped`').length, 1);
    assert.equal(deletingHints('run `dsh-ops cache reclaim --yes`').length, 1);
});
