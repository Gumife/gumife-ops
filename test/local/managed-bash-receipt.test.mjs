// L12: owned means "this copy's own receipt", so a hardlinked receipt (a claim by some other
// copy) must not authorize deleting the directory.

import { existsSync, linkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { managedBashInventory, removeManagedBash } = await import('../../lib/shells/manager.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

const home = mkdtempSync(join(os.tmpdir(), 'dsh-ops-home-'));
const store = join(home, 'dsh-ops', 'shells', 'bash');
const sha = 'b'.repeat(64);
const receipt = (overrides = {}) => JSON.stringify({
    schemaVersion: 1, name: 'bash', version: 'overrides-placeholder', sha256: sha, ...overrides,
});
const makeVersion = (version, text) => {
    const directory = join(store, version);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, '.provisioned.json'), text ?? receipt({ version }));
    return directory;
};
const owned = (directory) => managedBashInventory({ env: { DSH_HOME: home } })
    .find(entry => entry.directory === directory)?.owned;

const clean = makeVersion('1.0.0');
const linked = makeVersion('2.0.0');
const wrongSha = makeVersion('3.0.0', receipt({ version: '3.0.0', sha256: 'not-a-digest' }));
const wrongName = makeVersion('4.0.0', receipt({ version: '4.0.0', name: 'pwsh' }));

console.log('a receipt authorizes only its own directory');
check('a single-link receipt is owned', owned(clean) === true);
check('a receipt naming another shell is not owned', owned(wrongName) === false);
check('a receipt with a non-digest sha256 is not owned', owned(wrongSha) === false);

console.log('a hardlinked receipt is a claim by another copy');
let linkedOk = true;
try {
    linkSync(join(linked, '.provisioned.json'), join(linked, 'second-link'));
}
catch (error) {
    linkedOk = false;
    console.log(`  skip this filesystem cannot hardlink (${error.code ?? error.message})`);
}
if (linkedOk)
    check('the same receipt with nlink 2 is not owned', owned(linked) === false);

console.log('and removal leaves the unowned copies alone');
{
    const plan = removeManagedBash({ env: { DSH_HOME: home }, dryRun: true });
    check('the preview lists only the owned copy', plan.versions.length === 1 && plan.versions[0].directory === clean);
    const applied = removeManagedBash({ env: { DSH_HOME: home }, yes: true });
    check('the owned directory is gone', !existsSync(clean) && applied.action === 'removed');
    check('the hardlinked copy survives', !existsSync(linked) === false);
    check('the receipt-naming-other-shell copy survives', existsSync(wrongName));
}

rmSync(home, { recursive: true, force: true });
console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
