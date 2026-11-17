import { toOutcome } from '../../lib/projections/ptc/outcome.js'
let pass = 0, fail = 0
function check(n, c, d) { if (c) { pass = pass + 1; console.log('PASS ' + n) } else { fail = fail + 1; console.log('FAIL ' + n + ' :: ' + JSON.stringify(d)) } }
const args = { pattern: 'X', path: 'E:/x', limit: 3 }
const tok = 'ops-next-v1:' + JSON.stringify({ version: 1, tool: 'grep', args: { continuation: 'c' } })

const o1 = toOutcome('grep', args, { scanComplete: true, matchedTotal: 1689, matchedObserved: 42, complete: false, continuation: tok, items: [] })
check('C12 不完整但有总数 -> partial，且 coverage.matchedCount 只等于已观察量 42（不拿总数冒充已观察）', o1.status === 'partial' && o1.coverage.isComplete === false && o1.coverage.matchedCount === 42, o1.coverage)
check('C13 该 partial 的 data 仍原样保留 matchedTotal=1689 供人核对', o1.data.matchedTotal === 1689, o1.data)

const o2 = toOutcome('grep', args, { scanComplete: false, matchedObserved: 42, complete: false, items: [] })
check('C14 扫描没扫完且无续传 -> RESULT_PARTIAL（不许报 completed）', o2.status !== 'completed' && !!o2.error && o2.error.code === 'RESULT_PARTIAL', o2)
check('C15 该失败里没有 matchedTotal 字段被凭空造出', o2.data.matchedTotal === undefined, o2.data)

const o3 = toOutcome('grep', args, { scanComplete: true, matchedTotal: 1689, matchedObserved: 42, complete: false, continuation: tok })
check('C16 既无 status 也无 items 的回执 -> RESULT_UNKNOWN（缺执行回执，不猜完整）', !!o3.error && o3.error.code === 'RESULT_UNKNOWN', o3)

const o4 = toOutcome('glob', { pattern: ['*'] }, { scanComplete: true, complete: true, items: [] })
check('C17 完整 glob -> completed + coverage.isComplete=true', o4.status === 'completed' && o4.coverage.isComplete === true, o4)

console.log('summary pass=' + pass + ' fail=' + fail)
process.exit(fail === 0 ? 0 : 1)