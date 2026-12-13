#!/usr/bin/env node
/**
 * The prompt still taught `read`, `glob` and `grep` after the shadow replaced them
 * (upstream #1102, #1101) and left `read_image` looking like the text reader (#1085).
 * These checks pin the retiral: the assembly hook is not gated on the PTC presentation,
 * it only retires sections for a name the step cannot actually call, and the note names
 * the executable counterpart instead of the dead pointer.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(here, '../../lib/publication/replacements.js'), 'utf8');
const { retireToolSections, replacementNote } = await import(pathToFileURL(path.join(here, '../../lib/publication/replacements.js')).href);

let failed = 0;
const check = (name, condition, detail) => {
  if (condition) return;
  failed += 1;
  console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail));
};

const sections = () => [
  { name: 'tool:read', text: 'Use the read tool — not shell commands like cat, sed, head, or tail.', interpolate: true },
  { name: 'tool:write', text: 'Read the file before writing it.', interpolate: true },
  { name: 'tool:glob', text: 'Use the glob tool — not shell find.', interpolate: true },
];

// 1. A hidden name's section retires, everything else keeps its text untouched.
const one = retireToolSections(sections(), ['read'], 'NOTE', 'dsh-ops:replaced-official:native');
check('retires the hidden name', one.sections.some(section => section.name === 'tool:read') === false);
check('keeps the other sections', one.sections.filter(section => section.name !== 'dsh-ops:replaced-official:native').map(section => section.name).join(',') === 'tool:write,tool:glob');
check('reports that it placed the note', one.placed === true);

// 2. The note takes the retired section's position, so prompt order is unchanged.
check('note sits where the retired section sat', one.sections[0].name === 'dsh-ops:replaced-official:native', one.sections.map(section => section.name).join(','));
check('note is not interpolated', one.sections[0].interpolate === false);
check('note carries the text', one.sections[0].text === 'NOTE');

// 3. Every hidden name retires; the note still appears only once.
const many = retireToolSections(sections(), ['read', 'glob'], 'NOTE', 'note:1');
check('retires each hidden name', many.sections.filter(section => section.name.startsWith('tool:')).map(section => section.name).join(',') === 'tool:write');
check('one note for the whole assembly', many.sections.filter(section => section.name === 'note:1').length === 1);

// 4. Nothing to retire leaves the assembly alone, and says so.
const untouched = retireToolSections(sections(), ['grep'], 'NOTE', 'note:1');
check('no match means no change', untouched.placed === false);
check('no match keeps every section', untouched.sections.length === 3);
check('no match keeps the array contents', untouched.sections.map(section => section.name).join(',') === 'tool:read,tool:write,tool:glob');

// 5. The note names the executable counterpart, not the hidden name.
const note = replacementNote({ hidden: ['read'], counterparts: ['ops_inspect_local_file'], readImageVisible: true });
check('note names the counterpart', note.includes('ops_inspect_local_file'), note);
check('note says the official name is hidden', note.includes('Official read is hidden'), note);
check('note warns that guidance means the replacement', /means the replacement named here/u.test(note), note);

// 6. read_image is called out only when it is visible AND read is the one being replaced.
check('read_image note needs a visible read_image', /read_image reads images only/u.test(note), note);
const noImage = replacementNote({ hidden: ['read'], counterparts: ['ops_inspect_local_file'], readImageVisible: false });
check('a hidden read_image gets no line about itself', /read_image reads images only/u.test(noImage) === false, noImage);
const noRead = replacementNote({ hidden: ['glob'], counterparts: ['ops_glob'], readImageVisible: true });
check('no read in the set means no read_image line', /read_image reads images only/u.test(noRead) === false, noRead);

// 7. Plural wording for a set of names.
const plural = replacementNote({ hidden: ['read', 'glob'], counterparts: ['ops_inspect_local_file', 'ops_glob'] });
check('plural set reads as a set', plural.includes('Official read, glob are hidden') && plural.includes('call ops_inspect_local_file, ops_glob instead'), plural);

// 8. An empty set produces no note at all.
check('empty set has no note', replacementNote({ hidden: [], counterparts: [] }) === '');

// 9. The assembly hook exists and is not gated on the PTC presentation — that gate is the
//    upstream bug: native presets never pass it, so their dead pointers survived.
check('the hook is registered', /ctx\.on\('system-prompt\/assemble', async \(_assembly, context, next\) => \{/u.test(source));
check('the hook is not gated on ptc', /if \(stopped \|\| !ptc\)/u.test(source) === false);
check('the hook skips presentation probes', /if \(stopped \|\| keepOfficial\(\) \|\| isPresentationProbe\(context\)\)/u.test(source));
check('the hook respects a closed gate', /!gate\.allows\(agent\) \|\| broken\.has\(agent\)/u.test(source));

// 10. A tool this step can still call keeps its guidance: the retiral must ask the step.
check('the hook asks the step what is callable', /resolvedEntry\(tools, agent, name, context\.toolSet\)/u.test(source));
check('a callable official is skipped', /if \(callable\(official\)\)\n\s+continue;/u.test(source));

// 11. A shadow whose lease never settled proves nothing about hiding.
check('cancelled and failed leases are skipped', /lease === 'cancelled' \|\| lease === 'failed'/u.test(source));

// 12. The hook retires through the tested helper and names the counterparts.
check('the hook uses the helper', /retireToolSections\(result\.sections, hidden, replacementNote\(\{/u.test(source));
check('the hook names counterparts', /counterparts: hidden\.map\(name => targets\.get\(name\)\)/u.test(source));
check('the hook reports read_image visibility', /readImageVisible: callable\('read_image'\)/u.test(source));
check('an assembly with nothing to retire is returned unchanged', /retired\.placed \? \{ \.\.\.result, sections: retired\.sections \} : result/u.test(source));

if (failed > 0) {
  console.log('\n' + String(failed) + ' failed');
  process.exit(1);
}
console.log('prompt-dead-pointer: all checks passed');
