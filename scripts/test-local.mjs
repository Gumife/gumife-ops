/**
 * One working verification entry for this checkout.
 *
 * The inherited `npm test` / `npm run verify` chain points at scripts/build.mjs and
 * test/run.mjs, neither of which exists here; the suites that do live here are the
 * local regressions under test/local. This runs every one of them in a single node
 * --test process, so the exit code reflects the whole set.
 */
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '..', 'test', 'local');
const files = readdirSync(dir).filter((name) => name.endsWith('.test.mjs')).sort().map((name) => join(dir, name));
if (files.length === 0) {
    console.error('no test/local/*.test.mjs found');
    process.exit(2);
}
console.log('running ' + files.length + ' suites from test/local');
try {
    execFileSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
}
catch (error) {
    process.exit(error.status ?? 1);
}
