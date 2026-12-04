// A PTC step publishes only what the model loaded, so an unloaded name is an undefined property
// and the program dies with "TypeError: tools.ops_glob is not a function" before its own catch can
// run. The result is still readable in tools/post-execute, so the load instruction rides it.
// These checks pin the text decision: pure functions in, text out, nothing unrecognised touched.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const {
    LOADER_NAME, REPLACED_HOST_TOOLS, failureText, loadedInProgram, missingApiName, missingApiNotice, resultText, withNotice,
} = await import('../../lib/ptc/missing-api.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log('  ok   ' + name);
        return;
    }
    failed += 1;
    console.log('  FAIL ' + name + (note === '' ? '' : ' — ' + note));
};
const TE = (name) => 'Error: code run failed (exception): TypeError: tools.' + name + ' is not a function\n    at eval (eval at runProgram (<anonymous>))';
const KNOWN = new Set(['inspect_local_file', 'glob', 'grep', 'read_files', 'stat', 'write_file', 'edit_file', 'bash', 'result']);
const RESIDENT = new Set(['inspect_local_file', 'bash']);
const notice = (text, code = '', known = KNOWN, resident = RESIDENT) => missingApiNotice({ text, code, known, resident });

console.log('the failing name is read off the result');
check('a thrown missing name is reported', missingApiName(TE('ops_glob')) === 'ops_glob', String(missingApiName(TE('ops_glob'))));
check('the stack around it changes nothing', missingApiName('prefix\n' + TE('ops_grep') + '\nsuffix') === 'ops_grep');
check('the first failure wins', missingApiName(TE('ops_glob') + ' ' + TE('ops_grep')) === 'ops_glob');
check('a quoted or bracketed name is still read', missingApiName('TypeError: tools["ops_glob"] is not a function') === undefined, 'bracket form is a different failure');
check('an ordinary tool error is not this one', missingApiName('Error: path denied') === undefined);
check('empty text carries nothing', missingApiName('') === undefined);
check('a non-string is not read', missingApiName(undefined) === undefined);

console.log('the load list is read off the program');
check('one line, double quotes', loadedInProgram('await tools.ops_load_sdk({ tools: ["glob", "stat"] });').join(',') === 'glob,stat');
check('single quotes', loadedInProgram("tools.ops_load_sdk({tools:['grep']})").join(',') === 'grep');
check('the list may wrap lines', loadedInProgram('await tools.ops_load_sdk({ tools: [\n  "glob",\n  "read_files",\n] });').join(',') === 'glob,read_files');
check('two load calls merge', loadedInProgram('tools.ops_load_sdk({ tools: ["glob"] }); tools.ops_load_sdk({ tools: ["stat"] });').join(',') === 'glob,stat');
check('a program that loads nothing says so', loadedInProgram('tools.ops_glob({ pattern: ["*"] })').length === 0);
check('a non-string program says so', loadedInProgram(undefined).length === 0);

console.log('an unloaded OPS name gets the loader instruction');
const unloaded = notice(TE('ops_glob'));
check('it is recognised', unloaded?.kind === 'unloaded', JSON.stringify(unloaded));
check('it names the API to load', unloaded?.text.includes('"glob"'), unloaded?.text);
check('it names the loader', unloaded?.text.includes(LOADER_NAME), unloaded?.text);
check('it says the selection lands next step', unloaded?.text.includes('next model step'), unloaded?.text);
check('it warns the program catch cannot see it', unloaded?.text.includes('.catch()'), unloaded?.text);
check('the api is reported raw', unloaded?.api === 'glob', unloaded?.api);

console.log('a load in the same program is named as too late');
const late = notice(TE('ops_glob'), 'await tools.ops_load_sdk({ tools: ["glob"] });\nconst g = await tools.ops_glob({});');
check('it is recognised', late?.kind === 'late', JSON.stringify(late));
check('it says the load happened in this program', late?.text.includes('this same program'), late?.text);
check('it tells the model to split the programs', late?.text.includes('Put the load in one program'), late?.text);
const other = notice(TE('ops_grep'), 'await tools.ops_load_sdk({ tools: ["glob"] });');
check('loading a different name is not "late"', other?.kind === 'unloaded', other?.kind);

console.log('a replaced host name points at its OPS replacement');
const replaced = notice(TE('read'));
check('it is recognised', replaced?.kind === 'replaced', JSON.stringify(replaced));
check('it names the replacement', replaced?.text.includes('tools.ops_inspect_local_file'), replaced?.text);
check('a resident replacement needs no loading', replaced?.text.includes('needs no loading'), replaced?.text);
const writer = notice(TE('write'));
check('a non-resident replacement carries the load step', writer?.text.includes('ops_load_sdk({ tools: ["write_file"] })'), writer?.text);
check('every replaced name maps to a known API', Object.values(REPLACED_HOST_TOOLS).every(name => KNOWN.has(name) || name === 'inspect_local_file'), JSON.stringify(REPLACED_HOST_TOOLS));

console.log('everything else is left alone');
check('a name this step does not publish', notice(TE('ops_teleport')) === undefined);
check('a host tool OPS does not replace', notice(TE('bash')) === undefined, 'bash is resident and keeps its own name');
check('a resident API reported missing is our bug, not a lesson', notice(TE('ops_inspect_local_file')) === undefined);
check('an unrelated error', notice('Error: path denied') === undefined);
check('a known array works like a set', notice(TE('ops_glob'), '', ['glob'], ['inspect_local_file'])?.kind === 'unloaded');
check('an empty option bag is harmless', missingApiNotice(undefined) === undefined);

console.log('the notice rides the result without replacing it');
const result = { content: [{ type: 'text', text: 'Error: code run failed' }], isError: true };
const decision = { kind: 'accept' };
const merged = withNotice(decision, unloaded, result);
check('the original block survives', merged.content[0].text === 'Error: code run failed', JSON.stringify(merged.content));
check('the notice is appended as text', merged.content.length === 2 && merged.content[1].type === 'text');
check('the decision kind is kept', merged.kind === 'accept');
check('no notice means the same decision object', withNotice(decision, undefined, result) === decision);
const ownContent = withNotice({ kind: 'accept', content: [{ type: 'text', text: 'earlier handler' }] }, unloaded, result);
check('content a later handler set is extended, not dropped', ownContent.content[0].text === 'earlier handler', JSON.stringify(ownContent.content));
check('a result without content still gets the notice', withNotice({ kind: 'accept' }, unloaded, { isError: true }).content.length === 1);

console.log('the result text is what the model would read');
check('blocks join in order', resultText({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }) === 'a\nb');
check('the error message is included', resultText({ error: { message: 'boom' } }) === 'boom');
check('a non-text block is skipped', resultText({ content: [{ type: 'image' }, { type: 'text', text: 'x' }] }) === 'x');
check('an empty result says nothing', resultText(undefined) === '');
check('a missing name inside an error message is found', missingApiName(resultText({ error: { message: TE('ops_stat') } })) === 'ops_stat');

console.log('the hook is wired where the host hands over the result');
const source = readFileSync(join(root, 'lib', 'publication', 'ptc.js'), 'utf8');
check('the module is imported', source.includes("from '../ptc/missing-api.js'"));
check('the hook reads the result it was given', source.includes('failureText(result)'));
check('the notice is built from the step pool and its resident set', source.includes('known: pool, resident'));
check('the explained decision is what the shape notice builds on', source.includes('explainMissingApi(decision, code, result)'));
check('both exits carry the explanation', (source.match(/return explained;/gu) ?? []).length === 2, String((source.match(/return explained;/gu) ?? []).length));
check('the shape notice keeps it', source.includes('{ ...explained, additionalContexts:'));
check('a listener failure falls back to the untouched decision', source.includes('catch {\n                            return decision;\n                        }'));
check('only the root run_code call is inspected', source.includes("exec.name !== 'run_code' || exec.parent !== undefined"));
check('the hook is disposed with the entry', source.includes("entry.disposers.push(agent.ctx.on('tools/post-execute'"));

console.log('only a failed call is explained');
const printed = { isError: false, content: [{ type: 'text', text: TE('ops_glob') }] };
const died = { isError: true, content: [{ type: 'text', text: TE('ops_glob') }] };
check('a failed result yields the text it died on', failureText(died).includes('tools.ops_glob is not a function'));
check('the same sentence in a successful result yields nothing', failureText(printed) === '');
check('a result that never says it failed yields nothing', failureText({ content: printed.content }) === '');
check('a failed result with only an error message yields that', failureText({ isError: true, error: { message: 'TypeError: tools.ops_stat is not a function' } }) === 'TypeError: tools.ops_stat is not a function');
check('nothing at all yields nothing', failureText(undefined) === '');
check('printing the sentence is not a failure to explain', missingApiNotice({ text: failureText(printed), code: '', known: KNOWN, resident: RESIDENT }) === undefined);
check('dying on an unloaded name is still explained', missingApiNotice({ text: failureText(died), code: '', known: KNOWN, resident: RESIDENT })?.api === 'glob');
check('the hook matches the failure text, not every printed block', source.includes('missingApiNotice({ text: failureText(result)') && !source.includes('missingApiNotice({ text: resultText(result)'));

if (failed > 0) {
    console.log('\n' + failed + ' failed');
    process.exit(1);
}
console.log('\nall passed');
