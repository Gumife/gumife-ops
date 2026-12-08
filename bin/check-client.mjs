#!/usr/bin/env node
/**
 * Does the shipped client bundle still describe the sources it was baked from?
 *
 * lib/client.js is the only client artifact a running host loads; lib/client/*.js exist for
 * readability, so the two drift silently. `node bin/build-client.mjs` rebakes the bundle from
 * those sources, and this compares the structural contract the bake must preserve: module set,
 * import maps, exported names. It stays useful on its own because it also catches a hand-edited
 * bundle and a source that lost an export the page still requires.
 *
 * A difference that is known, explained and pinned in bin/client-baseline.json does not fail the
 * command; anything else does, and so does a baseline entry that no longer matches anything (a
 * silent baseline rots into "the check never fires", which is the state this file was written to
 * end). Entries are matched on structure — module, kind, and the specifier or name involved — not
 * on wording, so the messages below can be rephrased without invalidating the file.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const here = path.dirname(fileURLToPath(import.meta.url))
const { values } = parseArgs({
    options: {
        root: { type: 'string' },
        quiet: { type: 'boolean' },
        baseline: { type: 'string' },
    },
})
const root = path.resolve(values.root ?? path.join(here, '..'))

/** One module marker a bake writes: "client/row-schema.js":{imports:{…},run(…). */
const MODULE_MARKER = new RegExp('"([a-z0-9-]+/[A-Za-z0-9._-]+[.]js)":[{]imports:[{]([^}]*)[}]', 'gu')

export function analyseBundle(text) {
    const modules = new Map()
    const markers = [...text.matchAll(MODULE_MARKER)]
    for (const [index, match] of markers.entries()) {
        const imports = new Map()
        for (const pair of match[2].matchAll(new RegExp('"([^"]+)"\\s*:\\s*"([^"]+)"', 'gu')))
            imports.set(pair[1], pair[2])
        const start = match.index + match[0].length
        const end = index + 1 < markers.length ? markers[index + 1].index : text.length
        const body = text.slice(start, end)
        const exports = new Set([...body.matchAll(/exports[.]([A-Za-z0-9_$]+)\s*=/gu)].map((hit) => hit[1]))
        modules.set(match[1], { imports, exports })
    }
    return modules
}
/** Names a source module exports. `export *` is reported, never guessed at. */
export function sourceExports(text) {
    const names = new Set()
    for (const hit of text.matchAll(/export\s+(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z0-9_$]+)/gu))
        names.add(hit[1])
    for (const hit of text.matchAll(/export\s*[{]([^}]*)[}]/gu)) {
        for (const part of hit[1].split(',')) {
            const name = part.trim().replace(/^type\s+/u, '').split(/\s+as\s+/u).pop().trim()
            if (name)
                names.add(name)
        }
    }
    if (/export\s+default\s/u.test(text))
        names.add('default')
    return { names, star: /export\s+[*]\s+from/u.test(text) }
}

/** Module specifiers a source module imports, in source order. */
export function sourceImports(text) {
    const specs = []
    for (const hit of text.matchAll(/(?:^|[\s;])import\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gu))
        specs.push(hit[1])
    for (const hit of text.matchAll(/(?:^|[\s;])export\s+(?:[*]|[{][^}]*[}])\s+from\s+['"]([^'"]+)['"]/gu))
        specs.push(hit[1])
    return [...new Set(specs)]
}

const resolveSpecifier = (key, specifier) => path.posix.normalize(path.posix.join(path.posix.dirname(key), specifier))

/**
 * Compare one bundle text against one source map. Returns structured problems: the module, a
 * stable kind, the specifier or name involved, and the rendered message. `compare` below keeps
 * the old string-only shape for callers that just print.
 */
export function compareDetailed({ bundleText, sources }) {
    const problems = []
    const record = (key, kind, message, extra = {}) => problems.push({ key, kind, ...extra, message })
    const modules = analyseBundle(bundleText)
    if (modules.size === 0)
        record('lib/client.js', 'no-module-map', 'lib/client.js carries no module map; it is not a baked bundle')
    for (const key of sources.keys())
        if (!modules.has(key))
            record(key, 'missing-module', key + ': the source exists but the bundle never carries it')
    for (const key of modules.keys())
        if (!sources.has(key))
            record(key, 'extra-module', key + ': the bundle carries a module whose source file is gone')
    for (const [key, source] of sources) {
        const module = modules.get(key)
        if (!module)
            continue
        const exported = sourceExports(source)
        if (exported.star)
            record(key, 'star-export', key + ': export * from is not checked here; inline the names')
        for (const name of exported.names)
            if (!module.exports.has(name))
                record(key, 'missing-export', key + ': exports ' + name + ', which the bundle does not define', { name })
        const imported = sourceImports(source)
        for (const specifier of imported) {
            if (!specifier.startsWith('.'))
                continue
            const target = resolveSpecifier(key, specifier)
            const carried = module.imports.get(specifier)
            if (carried === undefined) {
                record(key, 'unmapped-import', key + ': imports ' + specifier + ', which the bundle does not map;'
                    + ' either the bake inlined it (compare the inlined values by hand) or the bundle predates this import'
                    + (modules.has(target) ? '' : ' (' + target + ' is not bundled at all)'), { specifier, target })
                continue
            }
            if (carried !== target)
                record(key, 'wrong-target', key + ': maps ' + specifier + ' to ' + carried + ' instead of ' + target, { specifier, carried, target })
        }
        for (const specifier of module.imports.keys())
            if (!imported.includes(specifier))
                record(key, 'dangling-import', key + ': the bundle maps ' + specifier + ' but the source never imports it', { specifier })
    }
    const seen = new Set()
    return problems.filter((problem) => {
        if (seen.has(problem.message))
            return false
        seen.add(problem.message)
        return true
    })
}

/** Compare one bundle text against one source map. Returns plain-language problems. */
export function compare({ bundleText, sources }) {
    return compareDetailed({ bundleText, sources }).map((problem) => problem.message)
}

/** The fields a baseline entry may pin. Everything present must equal the problem's field. */
const PINNED = ['key', 'kind', 'specifier', 'name', 'carried', 'target']

/**
 * Read a baseline file. Missing means "no baseline, every difference is unknown"; a malformed one
 * is an error rather than an empty baseline, because silently comparing nothing is how a guard
 * stops guarding.
 * @param file - absolute path to the JSON baseline.
 * @returns the parsed baseline, or null when the file does not exist.
 */
export function loadBaseline(file) {
    let text
    try {
        text = fs.readFileSync(file, 'utf8')
    }
    catch (error) {
        if (error?.code === 'ENOENT')
            return null
        throw error
    }
    let parsed
    try {
        parsed = JSON.parse(text)
    }
    catch (error) {
        throw new Error(file + ': not valid JSON (' + (error?.message ?? String(error)) + ')')
    }
    if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.differences))
        throw new Error(file + ': expected an object with a "differences" array')
    for (const [index, entry] of parsed.differences.entries()) {
        if (entry === null || typeof entry !== 'object' || typeof entry.key !== 'string' || typeof entry.kind !== 'string')
            throw new Error(file + ': differences[' + index + '] needs string "key" and "kind"')
    }
    return { differences: parsed.differences, reason: typeof parsed.reason === 'string' ? parsed.reason : '' }
}

/** Split problems into those the baseline pins and those it does not, plus entries that matched nothing. */
export function splitByBaseline(problems, baseline) {
    const entries = baseline?.differences ?? []
    const used = new Set()
    const known = []
    const unknown = []
    for (const problem of problems) {
        const index = entries.findIndex((entry, position) => !used.has(position)
            && PINNED.every((field) => entry[field] === undefined || entry[field] === problem[field]))
        if (index === -1)
            unknown.push(problem)
        else {
            used.add(index)
            known.push(problem)
        }
    }
    const stale = entries.filter((entry, position) => !used.has(position))
    return { known, unknown, stale }
}

const describeEntry = (entry) => [entry.key, entry.kind, entry.specifier, entry.name, entry.carried, entry.target]
    .filter((part) => part !== undefined).join(' ')

export function main() {
    const baselineFile = path.resolve(values.baseline ?? path.join(root, 'bin', 'client-baseline.json'))
    let baseline
    try {
        baseline = loadBaseline(baselineFile)
    }
    catch (error) {
        console.error('The client baseline is unreadable: ' + (error?.message ?? String(error)))
        console.error('Fix ' + baselineFile + '; an unreadable baseline must not pass the check.')
        process.exitCode = 2
        return
    }
    const keyOf = (file) => path.relative(path.join(root, 'lib'), file).split(path.sep).join('/')
    const clientDir = path.join(root, 'lib/client')
    const sourcePaths = fs.readdirSync(clientDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
        .map((entry) => path.join(clientDir, entry.name))
        .concat([path.join(root, 'lib/settings/runtime-contract.js'), path.join(root, 'lib/local/profile.js')])
        .filter((file) => fs.existsSync(file))
    const sources = new Map(sourcePaths.map((file) => [keyOf(file), fs.readFileSync(file, 'utf8')]))
    const problems = compareDetailed({ bundleText: fs.readFileSync(path.join(root, 'lib/client.js'), 'utf8'), sources })
    const { known, unknown, stale } = splitByBaseline(problems, baseline)

    if (stale.length > 0) {
        console.error('The client baseline names ' + stale.length + ' difference' + (stale.length === 1 ? '' : 's')
            + ' that no longer occurs (the bundle caught up, or the wording of the problem changed):')
        for (const entry of stale)
            console.error('  - ' + describeEntry(entry))
        console.error('')
        console.error('Remove those entries from ' + baselineFile + '. A baseline that keeps matching nothing is a guard')
        console.error('that stops guarding without saying so.')
        process.exitCode = 1
        return
    }
    if (unknown.length > 0) {
        console.error('The shipped client bundle is older than its sources (' + unknown.length + ' difference'
            + (unknown.length === 1 ? '' : 's') + (known.length ? ', plus ' + known.length + ' pinned in the baseline' : '') + '):')
        for (const problem of unknown)
            console.error('  - ' + problem.message)
        console.error('')
        console.error('Rebake it: npm run build:client (node bin/build-client.mjs; needs tsc on PATH or in $TSC).')
        console.error('Never hand-edit the bundle to silence this check; a difference the bake genuinely cannot reconcile')
        console.error('belongs in ' + baselineFile + ', explained and reviewed.')
        process.exitCode = 1
        return
    }
    if (values.quiet)
        return
    if (known.length === 0) {
        console.log('Client bundle matches its sources: ' + sources.size + ' modules, import maps and exports agree.')
        return
    }
    console.log('Client bundle matches its baseline: ' + known.length + ' known difference' + (known.length === 1 ? '' : 's')
        + ' in ' + sources.size + ' modules, all pinned in ' + path.relative(process.cwd(), baselineFile) + '.')
    for (const problem of known)
        console.log('  - ' + problem.message)
    if (baseline?.reason)
        console.log('Why: ' + baseline.reason)
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)
    main()
