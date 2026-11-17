import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const DIR = dirname(fileURLToPath(import.meta.url))
let pass = 0, fail = 0
function check(name, cond, detail) { if (cond) { pass = pass + 1; console.log('PASS ' + name) } else { fail = fail + 1; console.log('FAIL ' + name + ' :: ' + JSON.stringify(detail).slice(0, 300)) } }
function load(n) { return JSON.parse(readFileSync(join(DIR, 'out', n + '.json'), 'utf8')) }
function paths(d) { return (Array.isArray(d.items) ? d.items : []).map(function (x) { return String(x.path || '') }) }

const dir = load('dir-as-file')
check('W1 directory read as a file -> INVALID_ARGUMENT', dir.status === 'error' && dir.error && dir.error.code === 'INVALID_ARGUMENT', dir)
check('W2 the message names the way out', !!dir.error && String(dir.error.message).indexOf('choose a file, or list directory entries with the shell') >= 0, dir.error)
check('W3 the failure carries nextAction', !!dir.error && typeof dir.error.nextAction === 'string' && dir.error.nextAction.length > 0, dir.error)

const p1 = load('row-page1')
check('W4 row-truncated but fully scanned -> complete=false and scanComplete=true', p1.complete === false && p1.scanComplete === true, p1)
check('W5 a complete scan reports an honest total (matchedTotal===matchedObserved>0)', typeof p1.matchedTotal === 'number' && p1.matchedTotal === p1.matchedObserved && p1.matchedTotal > 0, { t: p1.matchedTotal, o: p1.matchedObserved })
check('W6 truncatedBy=row-limit', p1.truncatedBy === 'row-limit', p1.truncatedBy)
check('W7 pattern skips are accounted for (skipReasons.pattern matches skippedFiles)', !!p1.skipReasons && typeof p1.skipReasons.pattern === 'number' && p1.scannedFiles >= 1 && p1.skippedFiles === p1.skipReasons.pattern, { skipReasons: p1.skipReasons, scannedFiles: p1.scannedFiles, skippedFiles: p1.skippedFiles })
check('W8 page 1 holds 5 rows and the worker own handle (s1:...; the JS layer adds ops-next-v1: separately)', Array.isArray(p1.items) && p1.items.length === 5 && typeof p1.continuation === 'string' && p1.continuation.length > 20 && p1.continuation.indexOf('ops-next-v1:') !== 0, p1.continuation)

const p2 = load('resume')
const a = paths(p1), b = paths(p2)
const overlap = a.filter(function (x) { return b.indexOf(x) >= 0 })
check('W9 replaying the handle advances to a new page (no overlap with page 1)', p2.status === 'completed' && b.length === 5 && overlap.length === 0, { page1: a, page2: b })
check('W10 page 2 is itself continuable', typeof p2.continuation === 'string' && p2.continuation.length > 0, typeof p2.continuation)

const g = load('glob-details')
const kinds = (g.items || []).map(function (x) { return String(x.kind || '') })
check('W11 glob details marks directories and files apart (kind)', kinds.indexOf('directory') >= 0 && kinds.indexOf('file') >= 0, kinds)
check('W12 glob rows carry bytes(number) and modified(number, epoch ms)', (g.items || []).every(function (x) { return typeof x.bytes === 'number' && typeof x.modified === 'number' }), (g.items || [])[0])
check('W13 a complete glob is self-consistent (complete=true implies matchedTotal equals the row count)', g.complete === true && g.matchedTotal === (g.items || []).length, { complete: g.complete, matchedTotal: g.matchedTotal, items: (g.items || []).length })

const bc = load('bad-continuation')
check('W14 a garbage handle -> SEARCH_STALE, never a silent rescan of page 1', bc.status === 'error' && bc.error && bc.error.code === 'SEARCH_STALE', bc.error)
check('W15 SEARCH_STALE returns no rows', !Array.isArray(bc.items) || bc.items.length === 0, bc.items)

const gt = load('glob-docs-truncated')
check('W16 a truncated glob is self-consistent (complete=false, matchedTotal>=rows, handle present)', gt.complete === false && gt.matchedTotal >= (gt.items || []).length && typeof gt.continuation === 'string', { complete: gt.complete, matchedTotal: gt.matchedTotal, items: (gt.items || []).length })

console.log('summary pass=' + pass + ' fail=' + fail)
process.exit(fail === 0 ? 0 : 1)
