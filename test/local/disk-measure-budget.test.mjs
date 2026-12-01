// L13: measureFamily recursed into a family of families with no depth limit and handed every
// nested walk a fresh maxEntries allowance, so one deep temp tree cost a full budget per level.
// The allowance and the depth are now carried down.

import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

const { measureFamily, measureTree } = await import('../../lib/disk/measure.js');

const room = fs.mkdtempSync(join(os.tmpdir(), 'dsh-ops-measure-'));
const cleanup = () => fs.rmSync(room, { recursive: true, force: true });

/** A chain of matching directories, each holding two files of seven bytes. */
function chain(parent, depth) {
    let current = parent;
    for (let level = 0; level < depth; level += 1) {
        current = join(current, `fam-${level}`);
        fs.mkdirSync(current, { recursive: true });
        fs.writeFileSync(join(current, 'a.txt'), '1234567');
        fs.writeFileSync(join(current, 'b.txt'), '1234567');
    }
    return current;
}

const countStats = (run) => {
    const real = fs.lstatSync;
    let calls = 0;
    fs.lstatSync = function counted(...args) {
        calls += 1;
        return real.apply(this, args);
    };
    try {
        return { result: run(), calls };
    }
    finally {
        fs.lstatSync = real;
    }
};

try {
    console.log('a wide, deep family stays inside one allowance');
    {
        // Fanning out is what costs: the old code walked every matching child with a fresh
        // allowance, so the work grew with breadth **and** depth (3^4 directories here).
        const wide = join(room, 'wide');
        const grow = (directory, level) => {
            if (level === 0)
                return;
            for (let index = 0; index < 3; index += 1) {
                const child = join(directory, `fam-${level}-${index}`);
                fs.mkdirSync(child, { recursive: true });
                fs.writeFileSync(join(child, 'a.txt'), '1234567');
                grow(child, level - 1);
            }
        };
        fs.mkdirSync(wide);
        grow(wide, 4);
        const { result, calls } = countStats(() => measureFamily(wide, /^fam-/u, { maxEntries: 12, maxDepth: 8 }));
        check('the walk reports truncation', result.truncated === true);
        // 1 lstat for the family directory plus at most 12 for the entries the allowance
        // covers; the pre-fix code spent 43 on this tree (a fresh allowance at every level).
        check('it never spends more than the allowance plus the frames it walked',
            calls <= 20, `${calls} lstat calls for a 12-entry allowance`);
        check('the allowance is what stops it, not a per-level reset',
            JSON.stringify(result.skipped).includes('entry-budget'), JSON.stringify(result.skipped.slice(0, 3)));
    }

    console.log('a chain longer than maxDepth stops where the tree walk stops');
    {
        const long = join(room, 'long');
        fs.mkdirSync(long);
        chain(long, 8);
        const { result, calls } = countStats(() => measureFamily(long, /^fam-/u, { maxEntries: 5000, maxDepth: 2 }));
        check('the depth budget is reported', JSON.stringify(result.skipped).includes('depth-budget'), JSON.stringify(result.skipped));
        check('the descent stops there', calls <= 40, `${calls} lstat calls`);
    }

    console.log('a small family measures exactly as before');
    {
        const small = join(room, 'small');
        const inner = join(small, 'fam-0');
        fs.mkdirSync(join(inner, 'sub'), { recursive: true });
        fs.writeFileSync(join(inner, 'a.txt'), '12345');
        fs.writeFileSync(join(inner, 'sub', 'b.txt'), '123');
        fs.writeFileSync(join(small, 'not-a-family.txt'), '99999');
        const result = measureFamily(small, /^fam-/u, {});
        check('counts only matching children', result.count === 1, String(result.count));
        check('sums every file below them', result.bytes === 8, String(result.bytes));
        check('counts the files', result.files === 2, String(result.files));
        check('samples the matching child', result.samples.length === 1 && result.samples[0] === inner);
        check('nothing was truncated', result.truncated === false);
        check('a non-match is not a skip', result.skippedCount === 0, JSON.stringify(result.skipped));
    }

    console.log('a standalone tree walk is unchanged');
    {
        const tree = join(room, 'tree');
        fs.mkdirSync(join(tree, 'a', 'b'), { recursive: true });
        fs.writeFileSync(join(tree, 'a', 'x.txt'), '1234');
        fs.writeFileSync(join(tree, 'a', 'b', 'y.txt'), '12');
        const result = measureTree(tree, {});
        check('bytes are summed', result.bytes === 6, String(result.bytes));
        check('every file is counted', result.files === 2, String(result.files));
        check('the age is set', typeof result.ageMs === 'number');
        const budgeted = measureTree(tree, { maxEntries: 1, now: () => 0 });
        check('its own allowance still truncates', budgeted.truncated === true);
    }
}
finally {
    cleanup();
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
