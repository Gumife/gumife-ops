// A receipt that simply carries the right version could be hand-edited; a receipt that says "this is
// the upstream 0.5.4 binary, accepted for 0.5.4-local.5" is a decision someone can re-examine. The
// verdict makes that distinction load-bearing: skew passes only when it is written down, and a stale
// acceptance fails on the next version bump instead of ageing quietly into the release.

import fs from 'node:fs';
import path from 'node:path';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { provenanceVerdict } = await import('../../lib/execution/provenance.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};
const expected = { version: '9.9.9', target: 'linux-x64', name: 'dsh-ops-worker', sha256: 'a'.repeat(64) };
const receipt = (extra = {}) => ({ version: '9.9.9', target: 'linux-x64', executable: 'dsh-ops-worker', sha256: 'a'.repeat(64), ...extra });
const accepted = (extra = {}) => receipt({ version: '9.9.8', upstream_version: '9.9.8', accepted_for: '9.9.9', note: 'upstream prebuilt', ...extra });

console.log('an exact match needs no explanation');
{
    const verdict = provenanceVerdict(receipt(), expected);
    check('it is accepted', verdict.ok === true, JSON.stringify(verdict));
    check('it says nothing extra', verdict.warning === undefined, verdict.warning);
}

console.log('skew passes only when it is accepted in writing');
{
    const verdict = provenanceVerdict(accepted(), expected);
    check('it is accepted', verdict.ok === true, JSON.stringify(verdict));
    check('and it names the upstream version', (verdict.warning ?? '').includes('9.9.8'), verdict.warning);
    check('and it names the package version', (verdict.warning ?? '').includes('9.9.9'), verdict.warning);
}

console.log('a stale acceptance fails instead of ageing into the release');
{
    const verdict = provenanceVerdict(accepted({ accepted_for: '9.9.7' }), expected);
    check('it is refused', verdict.ok === false, JSON.stringify(verdict));
    check('both versions are named',
        (verdict.problem ?? '').includes('9.9.7') && (verdict.problem ?? '').includes('9.9.9'), verdict.problem);
}

console.log('an acceptance must carry all three facts');
{
    const noUpstream = provenanceVerdict(accepted({ upstream_version: undefined }), expected);
    check('no upstream_version is refused', noUpstream.ok === false, JSON.stringify(noUpstream));
    const wrongUpstream = provenanceVerdict(accepted({ upstream_version: '9.9.1' }), expected);
    check('an upstream_version that contradicts version is refused', wrongUpstream.ok === false, JSON.stringify(wrongUpstream));
    const noNote = provenanceVerdict(accepted({ note: '   ' }), expected);
    check('a blank note is refused', noNote.ok === false, JSON.stringify(noNote));
    const noNoteAtAll = provenanceVerdict(accepted({ note: undefined }), expected);
    check('a missing note is refused', noNoteAtAll.ok === false, JSON.stringify(noNoteAtAll));
}

console.log('the version is not the only fact');
{
    check('a different target is refused', provenanceVerdict(receipt({ target: 'darwin-x64' }), expected).ok === false);
    check('a different executable is refused', provenanceVerdict(receipt({ executable: 'other' }), expected).ok === false);
    const swapped = provenanceVerdict(receipt({ sha256: 'b'.repeat(64) }), expected);
    check('a replaced binary is refused', swapped.ok === false, JSON.stringify(swapped));
    check('and the refusal says the binary changed', (swapped.problem ?? '').includes('without being restaged'), swapped.problem);
    check('a non-object receipt is refused', provenanceVerdict(null, expected).ok === false);
    check('an array is refused', provenanceVerdict([], expected).ok === false);
    check('a bare string is refused', provenanceVerdict('9.9.9', expected).ok === false);
}

console.log('the receipts in this checkout pass the gate they were written for');
{
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const runtimeDir = path.join(root, 'runtime');
    const targets = fs.readdirSync(runtimeDir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
    check('there is at least one staged target', targets.length > 0, String(targets.length));
    for (const target of targets) {
        const receipt = JSON.parse(fs.readFileSync(path.join(runtimeDir, target, 'provenance.json'), 'utf8'));
        const name = receipt.executable;
        const verdict = provenanceVerdict(receipt, { version: pkg.version, target, name, sha256: receipt.sha256 });
        check(`${target} is accepted for ${pkg.version}`, verdict.ok === true, JSON.stringify(verdict));
        if (receipt.version !== pkg.version) {
            check(`${target} announces its upstream version`,
                (verdict.warning ?? '').includes(receipt.version), verdict.warning);
        }
    }
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
