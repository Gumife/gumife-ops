import { analyzeProgram, violationsOf, noticeText, createProgramLatch, NOTICE_HEADS } from '../../lib/ptc/batching-guidance.js'

let pass = 0, fail = 0
const ok = (name, condition) => { if (condition) pass += 1; else { fail += 1; console.log('FAIL ' + name) } }
const FILE_APIS = ['ops_glob', 'ops_grep', 'ops_read_files', 'ops_inspect_local_file', 'ops_edit_file']
const surface = (over) => ({ loader: true, resident: ['ops_inspect_local_file'], loadable: [], ...over })

// --- waiting is a shape, not a call count (#893)
ok('a lone wait_agent call is waiting', analyzeProgram('const r = await tools.wait_agent({});').isWaiting === true)
ok('a lone job_output call is waiting', analyzeProgram('const j = await tools.job_output({ job_id: "x" });').isWaiting === true)
ok('and neither earns the shape notice', (() => { const s = analyzeProgram('const r = await tools.wait_agent({});'); return violationsOf(s).shape === false })())
ok('two plain dispatches are still a single-operation step', violationsOf(analyzeProgram('const a = await tools.stat({path:"x"}); const b = await tools.stat({path:"y"});')).shape === true)
ok('a string that merely mentions job_output is not a wait', analyzeProgram('const msg = "job_output("; await tools.stat({ path: msg });').isWaiting === false)

// --- the bypass notice names only what the scope publishes
const legacy = noticeText('bypass')
ok('without a surface the shipped wording stands', legacy.includes('Only `ops_inspect_local_file` is resident'))
ok('the shipped wording still lists all five', FILE_APIS.every(n => legacy.includes(n)))
const wide = noticeText('bypass', surface({ loadable: FILE_APIS }))
ok('a full loader scope keeps the shipped hint', wide.includes('List with `ops_glob`, search with `ops_grep`'))
ok('and is told to load only missing names', wide.includes('load only missing names with `tools.ops_load_sdk`'))
const narrow = noticeText('bypass', surface({ loadable: ['ops_glob'] }))
ok('a narrow pool gets its own list', narrow.includes('Do file work with the APIs this scope publishes: `ops_glob`, `ops_inspect_local_file`'))
ok('and no dead name survives', !narrow.includes('ops_edit_file') && !narrow.includes('ops_grep'))
ok('and the pool boundary is stated', narrow.includes('an API outside that pool is not reachable'))
const noLoader = noticeText('bypass', surface({ loader: false }))
ok('without a loader the load sentence is gone', !noLoader.includes('ops_load_sdk'))
ok('and direct calls are the advice', noLoader.includes('There is no loader here: call those APIs directly'))
const empty = noticeText('bypass', surface({ loader: false, resident: [] }))
ok('a scope with no file API points at the official tools', empty.includes('No OPS file API is available here'))
ok('and says a retry will not publish one', empty.includes('retrying a name will not publish one'))
const emptyPool = noticeText('bypass', surface({ resident: [], loadable: [] }))
ok('an empty pool is not promised anything', emptyPool.includes('The loadable pool holds no file API either'))
ok('the plan and shape notices ignore the surface', noticeText('plan', narrow) === noticeText('plan') && noticeText('shape', narrow) === noticeText('shape'))

// --- the latch forwards the surface
const agent = { session: { id: 's1' } }
const latch = createProgramLatch()
const reserved = latch.observe(agent, 'import fs from "node:fs"; const a = await tools.stat({ path: "x" });', surface({ loadable: ['ops_glob'] }))
ok('the notice the latch reserves carries the scope', reserved.category === 'bypass' && reserved.text.includes('`ops_glob`, `ops_inspect_local_file`'))
ok('and every head still opens its own notice', reserved.text.startsWith(NOTICE_HEADS.bypass))

// --- static gates
const { readFileSync } = await import('node:fs')
const source = readFileSync(new URL('../../lib/ptc/batching-guidance.js', import.meta.url), 'utf8')
ok('the analyzer recognises waiting tools at a dispatch site', source.includes('WAITING_TOOL.test(match[1]'))
const publication = readFileSync(new URL('../../lib/publication/ptc.js', import.meta.url), 'utf8')
ok('the publication builds the surface from what it publishes', publication.includes('loader: plan.loader && pool.has(\'load_sdk\') && !catalog') && publication.includes('loadable: catalog ? [] : allowedApis(agent).map(publicToolName)'))
ok('and hands it to the latch', publication.includes('shapeLatch.observe(agent, code, guidanceSurface(agent))'))

console.log(`${pass} passed / ${fail} failed`)
if (fail > 0) process.exit(1)