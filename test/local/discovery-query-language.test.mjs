/**
 * A query with no English word cannot match English metadata, and the miss said only
 * "Refine the query". Capability metadata is English ("table", "pdf", "grep"), so a caller
 * working in Chinese got an empty result and no way to learn why.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DISCOVERY_TERMS } from '../../lib/capabilities/discovery.js';
import { DISCOVERY_TOOL_NAME } from '../../lib/capabilities/registry.js';
import { publicToolName } from '../../lib/policy.js';
import { missMessage, renderNativeDirectory } from '../../lib/discovery/prompt.js';
import { queryTerms, ranked } from '../../lib/discovery/ranking.js';
import { parseRequest, search } from '../../lib/discovery/search.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const POOL = Object.keys(DISCOVERY_TERMS);
const DISCOVER = publicToolName(DISCOVERY_TOOL_NAME);

const request = parseRequest({ query: ' 读表格 ' });
ok('1 parseRequest trims and lowercases', request.query === '读表格', JSON.stringify(request));
ok('2 a Chinese-only query matches nothing', JSON.stringify(search('读表格', POOL, 3)) === '[]', JSON.stringify(search('读表格', POOL, 3)));
ok('3 one English word is enough to match', search('读取 pdf', POOL, 3).includes('read_pdf'), JSON.stringify(search('读取 pdf', POOL, 3)));
ok('4 plain English still ranks as before', search('table', POOL, 3).includes('read_table'), JSON.stringify(search('table', POOL, 3)));

const miss = missMessage('读表格');
ok('5 the miss names the query it could not match', miss.includes('读表格'), miss);
ok('6 the miss says the metadata is English', miss.includes('English'), miss);
ok('7 the miss offers a word that would have matched', miss.includes('table') && miss.includes('pdf'), miss);
ok('8 the Chinese-only miss is not "refine the query"', !miss.includes('Refine the query'), miss);
ok('9 an English miss keeps the old sentence', missMessage('table') === 'No allowed, implemented capability matched. Refine the query; unavailable formats cannot be activated.', missMessage('table'));
const select = missMessage('select:nope');
ok('10 a bad select names the scope instead of the language', select.includes('No selectable capability is named "nope"') && select.includes(DISCOVER), select);
ok('11 a bad select does not talk about English words', !select.includes('English'), select);

ok('12 queryTerms keeps ASCII words and dedupes', JSON.stringify(queryTerms('pdf pdf table')) === JSON.stringify(['pdf', 'table']), JSON.stringify(queryTerms('pdf pdf table')));
ok('13 queryTerms is empty for prose with no ASCII word', JSON.stringify(queryTerms('读表格')) === '[]');
ok('14 ranked agrees with search on the same query', JSON.stringify(ranked('table', POOL, name => publicToolName(name), name => DISCOVERY_TERMS[name], 3)) === JSON.stringify(search('table', POOL, 3)));

const controller = read('lib/discovery/controller.js');
const prompt = read('lib/discovery/prompt.js');
const ranking = read('lib/discovery/ranking.js');
ok('15 the empty branch uses the helper', controller.includes(': missMessage(request.query) };'), controller.includes('Refine the query') ? 'still has the inline sentence' : 'no helper call');
ok('16 the controller keeps no copy of the old sentence', !controller.includes('Refine the query'));
ok('17 the helper keys off "no ASCII word"', prompt.includes('queryTerms(query).length === 0'), prompt.slice(0, 200));
ok('18 one definition of the terms', /const terms = queryTerms\(query\);/u.test(ranking) && (ranking.match(/query\.match\(/gu) ?? []).length === 1, String((ranking.match(/query\.match\(/gu) ?? []).length));

ok('19 renderNativeDirectory is untouched by this change', renderNativeDirectory([{ state: 'discoverable' }]).includes('select:exact_tool_name'));

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }
