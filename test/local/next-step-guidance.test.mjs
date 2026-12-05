import { nextStepFor, continueReading, CHANGE_FIRST } from '../../lib/projections/ptc/next-step.js'
import { toOutcome } from '../../lib/projections/ptc/outcome.js'
import { continuationFor } from '../../lib/projections/ptc/continuation.js'

let pass = 0, fail = 0
const ok = (name, condition) => { if (condition) { pass += 1 } else { fail += 1; console.log('FAIL ' + name) } }
const surface = (names, readOnly = false) => ({ callable: new Set(names), readOnly })

// --- nextStepFor: directory
const dirErr = { code: 'INVALID_ARGUMENT', message: 'C:/tmp is a directory', retry: 'after-input-change' }
const withGlob = nextStepFor('inspect_local_file', { path: 'C:/tmp' }, dirErr, {}, surface(['ops_glob', 'ops_read']))
ok('a directory with a callable listing names it', withGlob.includes('ops_glob {"path":"C:/tmp","pattern":["*"]}'))
ok('and still says what the path is', withGlob.startsWith('The path is a directory, not a file.'))
const noSurface = nextStepFor('inspect_local_file', { path: 'C:/tmp' }, dirErr, {}, undefined)
ok('no surface means no invented call', noSurface.includes('no directory-listing API is callable'))
const withoutGlob = nextStepFor('inspect_local_file', { path: 'C:/tmp' }, dirErr, {}, surface(['ops_stat']))
ok('a surface without glob is the same as no surface', withoutGlob.includes('no directory-listing API is callable'))
ok('a directory failure with no path arg gets no recommendation', nextStepFor('inspect_local_file', {}, dirErr, {}, surface(['ops_glob'])) === undefined)

// --- nextStepFor: encoding
const encErr = { code: 'ERR_INVALID_ENCODING', message: 'not utf-8', retry: 'after-input-change' }
ok('the calling tool may read a hex window itself', nextStepFor('inspect_local_file', { path: 'C:/a.bin' }, encErr, {}, undefined).includes('ops_inspect_local_file {"path":"C:/a.bin","view":"hex"}'))
ok('another tool needs an admitted surface', nextStepFor('read', { path: 'C:/a.bin' }, encErr, {}, surface(['ops_inspect_local_file'])).includes('view":"hex"'))
ok('and says so when nothing can read hex', nextStepFor('read', { path: 'C:/a.bin' }, encErr, {}, surface(['ops_stat'])).includes('no hex-capable reader'))
const partialItems = { items: [{ path: 'C:/ok.txt' }, { path: 'C:/bad.bin', error: { code: 'ERR_INVALID_ENCODING' } }] }
ok('a failed item names its own path', nextStepFor('read_files', { files: [] }, { code: 'RESULT_PARTIAL', message: 'Some items failed', retry: 'never' }, partialItems, surface(['ops_inspect_local_file'])).includes('C:/bad.bin'))

// --- nextStepFor: revision
const revErr = { code: 'REVISION_CONFLICT', message: 'changed', retry: 'after-state-change' }
ok('stat is the reader when it is callable', nextStepFor('write', { path: 'C:/a' }, revErr, {}, surface(['ops_stat'], false)).includes('ops_stat {"path":"C:/a"}, then re-submit'))
ok('a read-only scope is not told to re-submit', !nextStepFor('write', { path: 'C:/a' }, revErr, {}, surface(['ops_stat'], true)).includes('re-submit'))
ok('with no reader the sentence stays generic', nextStepFor('write', { path: 'C:/a' }, revErr, {}, surface([], false)).includes('with a callable read API'))
ok('an unrelated code gets no recommendation', nextStepFor('read', { path: 'C:/a' }, { code: 'IO_ERROR', message: 'x', retry: 'never' }, {}, surface(['ops_glob'])) === undefined)

// --- continueReading
const token = continuationFor('inspect_local_file', { path: 'C:/a', offset: 1, limit: 2 }, { items: [], nextOffset: 3 })
ok('a real token becomes a concrete call', typeof token === 'string' && continueReading(token).includes('ops_inspect_local_file {"path":"C:/a","offset":3,"limit":2}'))
ok('a forged token becomes nothing', continueReading('ops-next-v1:{"version":1,"tool":"bash","args":{}}') === undefined)
ok('CHANGE_FIRST is one sentence without a call', CHANGE_FIRST === 'Change the request arguments as the error message describes; an identical request fails identically.')

// --- toOutcome wiring
const outcome = (code, message, extra = {}) => toOutcome('read', { path: 'C:/a' }, { error: { code, message, ...extra } }, surface(['ops_glob']))
ok('local per-code guidance still wins over the generic sentence', outcome('INVALID_ARGUMENT', 'bad field').error.nextAction.startsWith('Correct the request'))
ok('a code without local guidance gets CHANGE_FIRST', outcome('EDIT_CONFLICT', 'stale', { effectState: 'none' }).error.nextAction === CHANGE_FIRST)
ok('unknown effects still dominate retry advice', outcome('EDIT_CONFLICT', 'stale').error.nextAction.includes('Verify the current state'))
const dir = toOutcome('inspect_local_file', { path: 'C:/tmp' }, { error: { code: 'INVALID_ARGUMENT', message: 'C:/tmp is a directory' } }, surface(['ops_glob']))
ok('the error branch forwards the surface', dir.error.nextAction.startsWith('The path is a directory, not a file. List its immediate entries with ops_glob {"path":"C:/tmp","pattern":["*"]}, then read one concrete file path.'))
const noSurf = toOutcome('inspect_local_file', { path: 'C:/tmp' }, { error: { code: 'IS_DIRECTORY', message: 'C:/tmp is a directory' } })
ok('a missing surface never invents a call', noSurf.error.nextAction.includes('no directory-listing API is callable'))
const partial = toOutcome('inspect_local_file', { path: 'C:/a', offset: 1, limit: 2 }, { items: [{ line: 1 }], nextOffset: 3, complete: false })
ok('a paged observation carries the next call', partial.status === 'partial' && partial.nextAction.startsWith('Continue this read with ops_inspect_local_file'))

// --- static gates
const { readFileSync } = await import('node:fs')
const native = readFileSync(new URL('../../lib/projections/native/runtime.js', import.meta.url), 'utf8')
ok('the native runtime resolves the callable surface at dispatch', native.includes('surfaceOf = (exec) =>') && native.includes('visibleNames(tools, exec.agent, exec.toolSet)'))
ok('and hands it to every adapted definition', native.includes('this.surfaceOf);'))
const canon = readFileSync(new URL('../../lib/projections/canonical-output.js', import.meta.url), 'utf8')
ok('the adapter forwards the surface per call', canon.includes('toOutcome(tool, args, await definition.execute(args, exec), surfaceFor?.(exec))'))

console.log(`${pass} passed / ${fail} failed`)
if (fail > 0) process.exit(1)