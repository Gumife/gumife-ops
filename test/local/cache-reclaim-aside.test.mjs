// L23: a reclaim that renamed an audit temporary aside and then failed to delete it left a
// file with a name the scanner did not recognize, so the comment "leaves the aside for the next
// run" was untrue. The aside is the same file and must be found and reclaimed again.

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { AUDIT_ASIDE_NAME, AUDIT_TMP_NAME, cacheInventory, cacheReclaim } =
    await import('../../lib/cli/cache-reclaim.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

const uuid = () => '01234567-89ab-cdef-0123-456789abcdef';
const tmpName = `j-${uuid()}.${uuid()}.tmp`;

console.log('the two names');
{
    check('a plain writer temporary matches', AUDIT_TMP_NAME.test(tmpName));
    check('its aside matches too', AUDIT_ASIDE_NAME.test(`${tmpName}.reclaim-zz9`));
    check('the plain pattern never matches an aside', !AUDIT_TMP_NAME.test(`${tmpName}.reclaim-zz9`));
    check('an aside of an aside is not the pattern (the name is anchored at the end)', !AUDIT_ASIDE_NAME.test(`${tmpName}.reclaim-zz9.reclaim-a1`));
    check('an unrelated file is not an aside', !AUDIT_ASIDE_NAME.test('notes.tmp.reclaim-zz9'));
}

const home = mkdtempSync(join(os.tmpdir(), 'dsh-ops-home-'));
const auditRoot = mkdtempSync(join(os.tmpdir(), 'dsh-ops-audit-'));
const store = join(auditRoot, '.dsh-ops');
mkdirSync(store, { recursive: true });
const plain = join(store, tmpName);
const aside = join(store, `${tmpName}.reclaim-zz9`);
writeFileSync(plain, 'writer');
writeFileSync(aside, 'leftover');

console.log('the inventory sees both');
{
    const items = cacheInventory({ home, roots: [auditRoot], tmpRoot: os.tmpdir() })
        .items.filter(item => item.kind === 'audit-tmp');
    const plainItem = items.find(item => item.path === plain);
    const asideItem = items.find(item => item.path === aside);
    check('the plain temporary is listed', plainItem?.decision === 'reclaimable' && plainItem.aside === undefined);
    check('the stranded aside is listed as an aside', asideItem?.decision === 'reclaimable' && asideItem.aside === true);
    check('its size is the file size', asideItem?.bytes === 'leftover'.length);
}

console.log('and a reclaim removes both');
{
    const result = cacheReclaim({ home, roots: [auditRoot], tmpRoot: os.tmpdir(), apply: true, allHostsStopped: true,
        kinds: ['audit-tmp'] });
    const actions = result.items.filter(item => item.kind === 'audit-tmp').map(item => item.action);
    check('both rows report deleted', actions.length === 2 && actions.every(action => action === 'deleted'), JSON.stringify(actions));
    check('the plain temporary is gone', !existsSync(plain));
    check('the stranded aside is gone', !existsSync(aside));
    check('the freed bytes count both files', result.deletedBytes === 'writer'.length + 'leftover'.length, String(result.deletedBytes));
    const after = cacheInventory({ home, roots: [auditRoot], tmpRoot: os.tmpdir() }).items.filter(item => item.kind === 'audit-tmp');
    check('nothing of either is left to scan', after.length === 0);
}

rmSync(home, { recursive: true, force: true });
rmSync(auditRoot, { recursive: true, force: true });
console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
