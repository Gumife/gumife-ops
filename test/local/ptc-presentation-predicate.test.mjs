// F262: the section name 'tools:ptc-only' and the "one run_code plus non-empty PTC text" judgement were
// copied into seven modules and nine places. They now live in one module, and this file keeps them
// there: behaviour first, then a structural check that the literal cannot drift back out.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
    activationIsPtc, hasPtcSection, isNativePresentation, isPtcAssembly, isPtcProbe, isPtcTools, PTC_ONLY_SECTION,
} from '../../lib/publication/presentation.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const assembly = (tools, sections) => ({ tools, sections });
const RUN_CODE = { name: 'run_code' };
const ptc = (text = 'the PTC pool') => ({ name: PTC_ONLY_SECTION, text });

test('F262 the PTC section is the one the host uses', () => {
    assert.equal(PTC_ONLY_SECTION, 'tools:ptc-only');
});

test('F262 one run_code plus PTC text is the whole judgement', () => {
    assert.equal(isPtcAssembly(assembly([RUN_CODE], [ptc()])), true);
    assert.equal(isPtcAssembly(assembly([RUN_CODE], [ptc('   ')])), false, 'whitespace is not PTC text');
    assert.equal(isPtcAssembly(assembly([RUN_CODE], [{ name: 'tools:other', text: 'x' }])), false);
    assert.equal(isPtcAssembly(assembly([RUN_CODE, { name: 'ops_files' }], [ptc()])), false);
    assert.equal(isPtcAssembly(assembly([{ name: 'ops_bash' }], [ptc()])), false);
    assert.equal(isPtcTools([RUN_CODE]), true);
    assert.equal(isPtcTools([]), false);
    assert.equal(isPtcTools([RUN_CODE, RUN_CODE]), false);
});

test('F262 the section test stands on its own for layers that only ask about text', () => {
    assert.equal(hasPtcSection(assembly([], [ptc()])), true);
    assert.equal(hasPtcSection(assembly([{ name: 'ops_bash' }], [ptc()])), true, 'the tools half is not part of this question');
    assert.equal(hasPtcSection(assembly([], [ptc('')])), false);
    assert.equal(hasPtcSection(assembly([], [])), false);
});


test('a step-less probe of a PTC scope still reads as PTC (0.3.0 per-step section text)', () => {
    const stepped = assembly([RUN_CODE], [ptc()]);
    const probed = assembly([RUN_CODE], [ptc('')]);
    assert.equal(isPtcProbe(stepped), true);
    assert.equal(isPtcProbe(probed), true, 'the section is present and the only tool is run_code');
    assert.equal(isPtcAssembly(probed), false, 'the strict assembly test still wants the text');
    assert.equal(isPtcProbe(assembly([{ name: 'ops_bash' }], [ptc('')])), false, 'not a PTC shape');
    assert.equal(isPtcProbe(assembly([RUN_CODE], [])), false, 'without the section it is not a PTC step');
});
test('F262 the public probes agree with the shared predicates', async () => {
    const prompt = (result) => ({ assemble: async () => result });
    const context = { agent: { options: {} }, signal: undefined };
    assert.equal(await activationIsPtc(prompt(assembly([RUN_CODE], [ptc()])), context), true);
    assert.equal(await activationIsPtc(prompt(assembly([RUN_CODE], [ptc(' ')]), { agent: { options: {} } }), { agent: { options: {} } }), false);
    assert.equal(await isNativePresentation(prompt(assembly([{ name: 'ops_bash' }], [ptc()])), { options: {} }), false);
    assert.equal(await isNativePresentation(prompt(assembly([{ name: 'ops_bash' }], [])), { options: {} }), true);
});

test('F262 the section literal lives in exactly one module', () => {
    const offenders = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(full);
                continue;
            }
            if (!/\.(?:js|mjs|ts)$/u.test(entry.name) || /\.d\.ts$/u.test(entry.name))
                continue;
            if (full.endsWith(path.join('publication', 'presentation.js')))
                continue;
            if (fs.readFileSync(full, 'utf8').includes('tools:ptc-only'))
                offenders.push(path.relative(ROOT, full));
        }
    };
    walk(path.join(ROOT, 'lib'));
    assert.deepEqual(offenders, [], 'every layer must ask presentation.js instead of copying the test');
});
