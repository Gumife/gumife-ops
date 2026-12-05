import { toOutcome } from '../../lib/projections/ptc/outcome.js'
import { continuationFor, decodeContinuation } from '../../lib/projections/ptc/continuation.js'

let pass = 0
let fail = 0
function check(name, cond, detail) {
  if (cond) { pass = pass + 1; console.log('PASS ' + name) }
  else { fail = fail + 1; console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail)) }
}
const args = { pattern: 'X', path: 'E:/x/docs', glob: ['**/*.md'], outputMode: 'files_with_matches', limit: 5 }
const tok = 'ops-next-v1:' + JSON.stringify({ version: 1, tool: 'grep', args: { pattern: 'X', path: 'E:/x/docs', continuation: 'inner' } })

const done = { status: 'completed', scanComplete: true, matchedTotal: 10, matchedObserved: 10, skippedFiles: 0, scannedFiles: 3, items: [], complete: true }
const o1 = toOutcome('grep', args, done)
check('C1 完整扫描 -> completed 且 coverage.isComplete=true 且无续传', o1.status === 'completed' && !!o1.coverage && o1.coverage.isComplete === true && o1.continuation === undefined, o1)

const part = { status: 'completed', scanComplete: true, matchedTotal: 1689, matchedObserved: 1689, truncatedBy: 'row-limit', items: [1], complete: false, continuation: tok }
const o2 = toOutcome('grep', args, part)
check('C2 不完整+合法续传 -> partial 且 isComplete=false', o2.status === 'partial' && o2.coverage.isComplete === false && typeof o2.continuation === 'string', o2)
const d2 = decodeContinuation(o2.continuation)
check('C3 续传句柄可解码且回到 grep 并带原始 pattern', !!d2 && d2.tool === 'grep' && d2.args.pattern === 'X', d2)

const bad = { status: 'completed', scanComplete: false, matchedObserved: 12, complete: false, continuation: tok, items: [] }
const o3 = toOutcome('grep', args, bad)
check('C4 scanComplete=false -> RESULT_PARTIAL 且保留 data', o3.status !== 'partial' && !!o3.error && o3.error.code === 'RESULT_PARTIAL' && o3.data === bad, o3)
check('C5 该失败文案含 no safe continuation', !!o3.error && o3.error.message.indexOf('no safe continuation') >= 0, o3.error)

const forged = { status: 'completed', scanComplete: true, matchedObserved: 5, complete: false, continuation: 'not-a-token', items: [] }
const o4 = toOutcome('grep', args, forged)
const d4 = o4.continuation ? decodeContinuation(o4.continuation) : undefined
check('C6 [行为记录] 内部续传串不校验，仅原样重放 args（非法串后果由 worker 承担）', o4.status === 'partial' && !!d4 && d4.args.continuation === 'not-a-token', o4)

const err = { error: { code: 'INVALID_ARGUMENT', message: 'inspect_local_file: path is a directory; choose a file, or list directory entries with the shell', nextAction: 'Correct the request or inspect the manifest.' } }
const o5 = toOutcome('inspect_local_file', { path: 'E:/x/docs' }, err)
// 2026-12-05（next-step 移植）：具体建议优先于 worker 那句泛化文案——目录错误叫它去看 manifest 是误导。
// 没有可调用面时不得凭空点名一个没发布的工具；给出可调用面时才写进具体调用。
check('C7 错误回执 -> 保留 code/message，nextAction 换成当前步骤能执行的那句', !!o5.error && o5.error.code === 'INVALID_ARGUMENT'
    && o5.error.message === err.error.message
    && o5.error.nextAction === 'The path is a directory, not a file, and no directory-listing API is callable in this step; supply one concrete file path.', o5)
const o5b = toOutcome('inspect_local_file', { path: 'E:/x/docs' }, err, { callable: new Set(['ops_glob']), readOnly: false })
check('C7b 可调用面里有 ops_glob 时写成参数合法的调用', !!o5b.error
    && o5b.error.nextAction.startsWith('The path is a directory, not a file. List its immediate entries with ops_glob {"path":"E:/x/docs","pattern":["*"]}'), o5b)

const o6 = toOutcome('grep', args, { scannedFiles: 3 })
check('C8 缺执行回执 -> RESULT_UNKNOWN', !!o6.error && o6.error.code === 'RESULT_UNKNOWN', o6)

check('C9 版本号不符的续传 token 解码为 undefined', decodeContinuation('ops-next-v1:' + JSON.stringify({ version: 2, tool: 'grep', args: {} })) === undefined, null)
check('C10 非前缀 token 解码为 undefined', decodeContinuation('xx' + tok) === undefined, null)
check('C11 结果引用消失时 continuationFor 不伪造续传', continuationFor('grep', args, { scanComplete: true, items: [] }) === undefined, null)

const tableArgs = { path: 'E:/x/table.csv', offset: 3, limit: 5 }
const settledPage = { status: 'completed', scanComplete: true, pageComplete: true, complete: true, rowsObserved: 4, rowCount: 4, rowTotal: 4, nextOffset: 5, items: [{ row: 3, cells: ['c'], lineStart: 4, lineEnd: 4 }] }
const o12 = toOutcome('read_table', tableArgs, settledPage)
check('C12 已完成的分页不再带 nextOffset，但仍报 coverage.isComplete=true', o12.status === 'completed' && o12.data.nextOffset === undefined && !!o12.coverage && o12.coverage.isComplete === true && o12.data.items.length === 1, o12)

const openPage = { status: 'completed', scanComplete: true, pageComplete: false, complete: false, rowsObserved: 4, rowCount: 2, total: 4, revision: '0123456789abcdef'.repeat(4), nextOffset: 3, items: [{ row: 1, cells: ['a'], lineStart: 1, lineEnd: 2 }, { row: 2, cells: ['b'], lineStart: 3, lineEnd: 3 }] }
const o13 = toOutcome('read_table', { path: 'E:/x/table.csv', offset: 1, limit: 2 }, openPage)
check('C13 未完成的分页保留 nextOffset 且带续传', o13.status === 'partial' && o13.data.nextOffset === 3 && typeof o13.continuation === 'string' && o13.coverage.isComplete === false, o13)

console.log('summary pass=' + pass + ' fail=' + fail)
process.exit(fail === 0 ? 0 : 1)