/**
 * `ladder --json` reports the rung verdict once, under `levels`.
 *
 * It used to carry a second `rungs: []` key, filled by parsing `## Rung N — title` headings
 * out of the rendered tooling section. The renderer stopped emitting those headings
 * (\`renderToolingPolicy\` is a markdown table now), so the key could only ever be an empty array and
 * the parser was unreachable. These checks pin the single source of truth and keep the dead
 * second shape from creeping back.
 */
import fs from 'node:fs';
import path from 'node:path';
import { commandLadder, ladderFor } from '../../lib/cli/report.js';
import { renderToolingPolicy } from '../../lib/policy.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const source = fs.readFileSync(path.join(ROOT, 'lib', 'cli', 'report.js'), 'utf8');
const declarations = fs.readFileSync(path.join(ROOT, 'lib', 'cli', 'report.d.ts'), 'utf8');

const captureJson = () => {
    const chunks = [];
    const write = process.stdout.write;
    process.stdout.write = (chunk) => { chunks.push(String(chunk)); return true; };
    try { return { code: commandLadder({ json: true, configFile: undefined }), text: chunks.join('') }; }
    finally { process.stdout.write = write; }
};

const json = captureJson();
const report = JSON.parse(json.text);

ok('1 ladder --json still exits 0', json.code === 0, String(json.code));
ok('2 the report names the rungs once, under levels', Object.keys(report).join(',') === 'worker,shells,bashIpc,levels,policy', Object.keys(report).join(','));
ok('3 there is no second, always-empty rungs key', !('rungs' in report), JSON.stringify(report.rungs));
ok('4 levels carries the three booleans', typeof report.levels.files === 'boolean' && typeof report.levels.bash === 'boolean' && typeof report.levels.pwsh === 'boolean', JSON.stringify(report.levels));
ok('5 the rendered tooling section has no rung headings to parse', !/^## Rung /mu.test(report.policy));
ok('6 the tooling section is still rendered when tools are published', report.policy.length > 0, String(report.policy.length));

// ladderFor derives the same three rungs the prompt advertises.
const shells = (bash, pwsh) => ({ bash: { available: bash }, pwsh: { available: pwsh } });
ok('7 nothing resolved, nothing offered', JSON.stringify(ladderFor({ worker: { resolved: false }, shells: shells(false, false), config: { publishBashTool: true } })) === JSON.stringify({ files: false, bash: false, pwsh: false }));
ok('8 a native worker offers the file rung', ladderFor({ worker: { resolved: true }, shells: shells(false, false), config: { publishBashTool: true } }).files === true);
ok('9 bash needs both the resolution and the publish switch', ladderFor({ worker: { resolved: false }, shells: shells(true, false), config: { publishBashTool: false } }).bash === false);
ok('10 bash is offered when both hold', ladderFor({ worker: { resolved: false }, shells: shells(true, false), config: { publishBashTool: true } }).bash === true);
ok('11 pwsh follows its own resolution', ladderFor({ worker: { resolved: false }, shells: shells(false, true), config: { publishBashTool: true } }).pwsh === true);

// The renderer is what made the old parser dead: it emits a table, not headings.
const rendered = renderToolingPolicy({ published: ['ops_inspect_local_file', 'ops_grep', 'ops_bash'], extraGuidance: '' });
ok('12 the renderer emits no rung heading', !/^## Rung /mu.test(rendered), rendered.split('\n')[0]);
ok('13 the renderer still names the tools it offers', rendered.includes('ops_grep'), rendered.slice(0, 120));

// Static gates: the removed shape must not come back as an unreachable second report.
ok('14 the dead parser is gone from the source', !source.includes('renderedRungs'));
ok('15 the report no longer carries an empty rungs array', !/\brungs:\s*\[\]/u.test(source));
ok('16 the declaration file does not export the dead parser', !declarations.includes('renderedRungs'));

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }
