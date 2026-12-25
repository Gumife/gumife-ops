// L26: the retired-row guard looks for the merged row by id and name. The expression named the
// upstream package, so it never matched this fork's row and every legacy row looked live — the
// guard that keeps a saved `dsh-ops-<component>` entry from mounting a second copy was open.
import fs from 'node:fs';
import { beginMergedRow, endMergedRow, mergedBundle, mergedRowIn, retired } from '../../lib/settings/legacy.js';
import { IDENTITY } from '../../lib/local/profile.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => {
    if (condition) { passed += 1; console.log('ok   ' + name); }
    else { failures.push(name); console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail)); }
};
const row = (id, name, indent = '      ') => `- insert:\n    - id: ${id}\n${indent}name: ${name}\n`;

// The shipped patch is the case that was broken: same shell of YAML, this fork's specifier.
const shipped = fs.readFileSync(new URL('../../cordis.patch.yml', import.meta.url), 'utf8');
ok('L26 the shipped patch declares the merged row', mergedRowIn(shipped) === true);
ok('L26 mergedBundle reads the shipped patch', mergedBundle() === true);
ok('L26 a row written for the upstream package does not count', mergedRowIn(row('dsh-ops', 'dsh-ops')) === false);
ok('L26 an id without a name does not count', mergedRowIn('- insert:\n    - id: dsh-ops-local\n') === false);
ok('L26 a name that differs from the id does not count', mergedRowIn(row('dsh-ops-local', 'dsh-other')) === false);
ok('L26 the id and name may be indented differently', mergedRowIn(row(IDENTITY.packageName, IDENTITY.packageName, '\t')) === true);
ok('L26 a name on the same line does not count', mergedRowIn('- id: dsh-ops-local name: dsh-ops-local') === false);
ok('L26 non-string input is not a match',
    mergedRowIn(undefined) === false && mergedRowIn('') === false && mergedRowIn('- id: dsh-ops-local\n  name: dsh-ops-local', '') === false);
ok('L26 a dotted specifier is matched literally, not as a pattern',
    mergedRowIn(row('dsh-ops.x', 'dsh-ops.x'), 'dsh-ops.x') === true
    && mergedRowIn(row('dsh-opsXx', 'dsh-opsXx'), 'dsh-ops.x') === false);

// retired() is the guard the legacy component modules call first.
const warnings = [];
const stub = { logger: { warn: (message) => warnings.push(message) } };
ok('L26 a legacy row is refused', retired(stub, 'tui') === true);
ok('L26 and it says so once, naming the row', warnings.length === 1 && warnings[0].includes('"tui"') && warnings[0].includes('retired'),
    JSON.stringify(warnings));
ok('L26 a missing context is not a refusal', retired(null, 'tui') === false && retired(undefined, 'tui') === false);
beginMergedRow();
ok('L26 nothing is refused while the merged row mounts its own features', retired(stub, 'tui') === false);
endMergedRow();
ok('L26 the window closes again', retired(stub, 'tui') === true);
process.env.DSH_OPS_LEGACY_ROWS = '1';
ok('L26 the verification escape hatch keeps a legacy row usable', retired(stub, 'tui') === false);
delete process.env.DSH_OPS_LEGACY_ROWS;
ok('L26 and removing it restores the refusal', retired(stub, 'tui') === true);

// Every legacy module must actually call the guard; a module that forgets it is unprotected.
const legacy = ['background', 'file', 'panel', 'shell', 'tui', 'discovery', 'mode-minimal', 'mode-standard', 'mode-ptc',
    'mode-cordis', 'mode-ops-ptc'];
const missing = legacy.filter(name => {
    const file = name === 'discovery'
        ? new URL('../../lib/discovery/index.js', import.meta.url)
        : new URL('../../lib/components/' + name + '/index.js', import.meta.url);
    return !fs.readFileSync(file, 'utf8').includes('retiredLegacyRow(');
});
ok('L26 every legacy row calls the guard', missing.length === 0, missing.join(', '));

console.log('');
console.log(passed + ' passed, ' + failures.length + ' failed');
if (failures.length > 0) {
    console.log('failed: ' + failures.join('; '));
    process.exit(1);
}
