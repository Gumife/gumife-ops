import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
    createPublicationLog,
    MAX_WRITE_FAILURES,
    publicationTarget,
    sessionIdOf,
    PUBLICATION_LOG_ENV,
    LEGACY_PUBLICATION_LOG_ENV,
    LAYERS,
    REASONS,
} from '../../lib/publication/publication-ledger.js';

const NL = String.fromCharCode(10);
const root = path.resolve(import.meta.dirname, '../..');
const read = (file) => readFileSync(path.join(root, 'lib', file), 'utf8');
const scratch = () => mkdtempSync(path.join(tmpdir(), 'pub-ledger-'));
const lines = (file) => readFileSync(file, 'utf8').split(NL).filter(Boolean).map((line) => JSON.parse(line));
const base = { layer: 'shell' };

/** Every .js under lib, so a new layer cannot escape the coverage assertions below. */
function libSources(dir = path.join(root, 'lib')) {
    const found = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory())
            found.push(...libSources(full));
        else if (entry.name.endsWith('.js'))
            found.push(full);
    }
    return found;
}

// --- the sink itself --------------------------------------------------------

test('the default target lives under the operator home, so a restart cannot erase it', () => {
    const target = publicationTarget({ DSH_HOME: path.join('C:', 'home', 'x') });
    assert.deepEqual(target.split(/[\\/]/).slice(-3), ['dsh-ops', 'publication', 'publication.jsonl']);
});

test('an empty or whitespace DSH_HOME still yields an absolute target under the OS home', () => {
    // `path.join('', 'dsh-ops', ...)` is relative: the sink would land in whatever directory the
    // process was started in rather than under a home, and `??` does not catch the empty string.
    const fallback = publicationTarget({});
    assert.ok(path.isAbsolute(fallback), 'the default target is absolute');
    assert.equal(publicationTarget({ DSH_HOME: '' }), fallback, 'an empty DSH_HOME falls back instead of going relative');
    assert.equal(publicationTarget({ DSH_HOME: '   ' }), fallback, 'a whitespace-only DSH_HOME falls back too');
    assert.ok(path.isAbsolute(publicationTarget({ DSH_HOME: path.join('D:', 'ops-home') })), 'a configured home is resolved');
});

test('0 switches the sink off and a path redirects it, under either switch name', () => {
    assert.equal(publicationTarget({ [PUBLICATION_LOG_ENV]: '0' }), undefined);
    assert.equal(publicationTarget({ [PUBLICATION_LOG_ENV]: 'false' }), undefined);
    assert.notEqual(publicationTarget({ [PUBLICATION_LOG_ENV]: '1' }), undefined);
    assert.equal(publicationTarget({ [PUBLICATION_LOG_ENV]: path.join('D:', 'tmp', 'pub.jsonl') }), path.resolve(path.join('D:', 'tmp', 'pub.jsonl')));
    assert.equal(publicationTarget({ [LEGACY_PUBLICATION_LOG_ENV]: path.join('D:', 'tmp', 'old.jsonl') }), path.resolve(path.join('D:', 'tmp', 'old.jsonl')), 'an existing profile keeps its switch');
    assert.equal(publicationTarget({ [PUBLICATION_LOG_ENV]: '0', [LEGACY_PUBLICATION_LOG_ENV]: '1' }), undefined, 'the new switch wins when both are set');
});

test('a record carries only the whitelisted keys', () => {
    const file = path.join(scratch(), 'pub.jsonl');
    const log = createPublicationLog({ target: file });
    const ok = log.record({ kind: 'publish', layer: 'ptc', site: 'ptc:register', session: 's-1', generation: 3, published: true, probe: true, action: 'register', tools: 4, prompt: 'leak me' });
    assert.equal(ok, true);
    const [entry] = lines(file);
    assert.deepEqual(Object.keys(entry).sort(), ['action', 'at', 'generation', 'kind', 'layer', 'pid', 'probe', 'published', 'session', 'site', 'tools']);
    assert.equal(entry.layer, 'ptc');
    assert.equal(entry.site, 'ptc:register');
    assert.equal(entry.tools, 4);
});

test('a clipped note is the only free text a record may carry', () => {
    const file = path.join(scratch(), 'pub.jsonl');
    const log = createPublicationLog({ target: file });
    assert.equal(log.record({ kind: 'error', layer: 'kernel', site: 'kernel:result', reason: 'cleanup-failed', action: 'other', note: 'x'.repeat(200) }), true);
    const [entry] = lines(file);
    assert.equal(entry.note.length, 120, 'a clipped note keeps one record smaller than any file body');
    assert.equal(log.record({ kind: 'error', layer: 'kernel', note: 42 }), false, 'a note is text, never an object');
    assert.equal(lines(file).length, 1, 'a refused record writes nothing');
});

test('a record names the API it is about, clipped, and still drops keys nobody lists', () => {
    const file = path.join(scratch(), 'api.jsonl');
    const log = createPublicationLog({ target: file });
    assert.equal(log.record({ kind: 'publish', layer: 'ptc', site: 'ptc:load', api: 'stat', action: 'load', published: true }), true);
    assert.equal(log.record({ kind: 'publish', layer: 'ptc', site: 'ptc:load', api: 'x'.repeat(90), action: 'load', published: false }), true);
    const [first, second] = lines(file);
    assert.equal(first.api, 'stat', 'five call sites pass an API name; dropping it makes a load unattributable');
    assert.equal(second.api.length, 64, 'one API name cannot grow a record without bound');
    assert.equal(first.prompt, undefined);
});

test('an unknown kind, layer or reason is refused instead of written', () => {
    const file = path.join(scratch(), 'pub.jsonl');
    const log = createPublicationLog({ target: file });
    assert.equal(log.record({ kind: 'resurrect', layer: 'shell' }), false, 'unknown kind');
    assert.equal(log.record({ kind: 'publish' }), false, 'a layer is mandatory: one file otherwise mixes five stories');
    assert.equal(log.record({ kind: 'publish', layer: 'nope' }), false, 'unknown layer');
    assert.equal(log.record({ kind: 'error', layer: 'ptc', reason: 'because' }), false, 'a free-text reason would be uncomparable');
    assert.equal(log.record(undefined), false);
    assert.equal(existsSync(file), false, 'nothing is created for a refused record');
});

test('every declared layer and reason is accepted', () => {
    const file = path.join(scratch(), 'pub.jsonl');
    const log = createPublicationLog({ target: file });
    for (const layer of LAYERS)
        assert.equal(log.record({ kind: 'publish', layer }), true, layer);
    for (const reason of REASONS)
        assert.equal(log.record({ kind: 'error', layer: 'shell', reason }), true, reason);
});

test('a write failure is reported, never thrown at the publish site', () => {
    const file = path.join(scratch(), 'pub.jsonl');
    const log = createPublicationLog({ target: file, write: () => { throw new Error('disk gone'); } });
    assert.equal(log.record({ kind: 'publish', layer: 'shell' }), false);
});

test('one transient write failure does not silence the ledger', () => {
    let attempts = 0;
    const file = path.join(scratch(), 'pub.jsonl');
    const log = createPublicationLog({
        target: file,
        write: (line) => {
            attempts += 1;
            if (attempts === 1)
                throw new Error('EBUSY: the file is being scanned');
            appendFileSync(file, line);
        },
    });
    assert.equal(log.record({ kind: 'publish', layer: 'shell' }), false);
    assert.equal(log.record({ kind: 'publish', layer: 'shell' }), true, 'the next record is written');
    assert.equal(attempts, 2);
    assert.equal(lines(file).length, 1);
});

test('the sink closes only after repeated consecutive failures', () => {
    let attempts = 0;
    const file = path.join(scratch(), 'pub.jsonl');
    const log = createPublicationLog({ target: file, write: () => { attempts += 1; throw new Error('disk gone'); } });
    for (let index = 0; index < MAX_WRITE_FAILURES - 1; index += 1)
        assert.equal(log.record({ kind: 'publish', layer: 'shell' }), false);
    assert.equal(attempts, MAX_WRITE_FAILURES - 1, 'a sink that still might recover keeps trying');
    assert.equal(log.record({ kind: 'publish', layer: 'shell' }), false);
    assert.equal(attempts, MAX_WRITE_FAILURES);
    assert.equal(log.record({ kind: 'publish', layer: 'shell' }), false);
    assert.equal(attempts, MAX_WRITE_FAILURES, 'a closed sink stops trying');
});

test('a success in between resets the count', () => {
    const file = path.join(scratch(), 'pub.jsonl');
    const outcomes = [false, false, true, false, false, true];
    let index = 0;
    const log = createPublicationLog({
        target: file,
        write: (line) => {
            const outcome = outcomes[index] ?? true;
            index += 1;
            if (!outcome)
                throw new Error('temporarily unavailable');
            appendFileSync(file, line);
        },
    });
    assert.deepEqual(outcomes.map(() => log.record({ kind: 'publish', layer: 'shell' })), outcomes);
});

test('a refused rotation keeps the line instead of losing it', () => {
    const file = path.join(scratch(), 'pub.jsonl');
    writeFileSync(file, 'x'.repeat(64), 'utf8');
    // The rotation target already exists as a directory, so the rename cannot succeed.
    mkdirSync(file + '.1');
    const log = createPublicationLog({ target: file, limit: 16 });
    assert.equal(log.record({ kind: 'publish', layer: 'shell' }), true);
    assert.equal(statSync(file).isFile(), true);
    assert.ok(statSync(file).size > 64, 'the line was appended to the existing file');
    assert.equal(existsSync(file + '.1'), true);
});

test('one rotation per process, then the sink keeps appending', () => {
    const file = path.join(scratch(), 'pub.jsonl');
    writeFileSync(file, 'x'.repeat(64), 'utf8');
    const log = createPublicationLog({ target: file, limit: 16 });
    assert.equal(log.record({ kind: 'publish', layer: 'shell', generation: 1 }), true);
    assert.equal(statSync(file + '.1').size, 64);
    assert.equal(log.record({ kind: 'skip', layer: 'shell', generation: 1 }), true);
    assert.equal(lines(file).length, 2);
});

test('the session id is clipped so one record stays one line', () => {
    const file = path.join(scratch(), 'pub.jsonl');
    const log = createPublicationLog({ target: file });
    log.record({ kind: 'publish', layer: 'shell', session: 'a'.repeat(200) });
    assert.equal(lines(file)[0].session.length, 64);
});

test('sessionIdOf reads the Agent session and never throws', () => {
    assert.equal(sessionIdOf({ session: { id: 's-9' } }), 's-9');
    assert.equal(sessionIdOf({}), undefined);
    assert.equal(sessionIdOf(undefined), undefined);
    const hostile = {};
    Object.defineProperty(hostile, 'session', { get() { throw new Error('gone'); } });
    assert.equal(sessionIdOf(hostile), undefined, 'a failing getter must not break the publish path');
});

// --- the wiring in every layer ----------------------------------------------

test('the shell layer records through the shared sink and tags itself', () => {
    const source = read('session-shells.js');
    assert.ok(source.includes("from './publication/publication-ledger.js'"), 'the shared sink is the only one');
    assert.ok(!source.includes("from './shells/publication-ledger.js'"), 'the old private path is not imported any more');
    assert.ok(source.includes("layer: 'shell', site: 'shell:reconcile'"), 'a shell record says which layer and site it came from');
    for (const kind of ['skip', 'publish', 'withdraw', 'probe-miss'])
        assert.ok(source.includes("record('" + kind + "', "), 'the ' + kind + ' verdict is recorded');
    assert.ok(source.includes("action: 'kept'"), 'a skipped pass says which kind of skip it was');
    assert.ok(source.includes("action: 'republish'"), 'a probe miss reads differently from a deliberate withdrawal');
    assert.ok(source.includes("'mask'"), 'masking an inherited tool is not mistaken for a clear');
    assert.ok(!source.includes('appendFileSync'), 'the publisher never writes the file itself');
});

test('the probe verdict is read before the skip decision, never after', () => {
    const source = read('session-shells.js');
    const probeAt = source.indexOf('const visible = publishable ? registrationVisible(');
    const skipAt = source.indexOf('if (entry.dispose && entry.published === publishable');
    assert.ok(probeAt > 0 && skipAt > probeAt, 'the pass cannot trust its own flag without probing first');
    assert.ok(source.indexOf('const stale = publishable && entry.published === true') > skipAt, 'a stale flag is only known after the skip test fails');
});

test('a lost registration is recorded on the pass that answers it', () => {
    const source = read('session-shells.js');
    const missAt = source.indexOf("record('probe-miss'");
    // The publish verdict now lives in the admit helper, so ordering is asserted against the resolve
    // call that answers the miss, not against the helper's definition site.
    const republishAt = source.indexOf("publish(entry, definition, generation, wasPublished ? 'restore' : 'register')");
    assert.ok(missAt > 0 && republishAt > missAt, 'the miss is recorded before the republish that answers it');
    assert.ok(source.includes("wasPublished ? 'restore' : 'register'"), 'the sink says whether this was a first publish or a repair');
});

test('every publication callback in lib/tags its layer, so no site is anonymous', () => {
    const offenders = [];
    for (const file of libSources()) {
        const source = readFileSync(file, 'utf8');
        let at = source.indexOf('publicationRecord({');
        while (at >= 0) {
            const call = source.slice(at, at + 260);
            if (!call.includes("layer: '") || !call.includes("site: '"))
                offenders.push(path.relative(root, file) + '@' + at);
            at = source.indexOf('publicationRecord({', at + 1);
        }
    }
    assert.deepEqual(offenders, [], 'a record without layer/site cannot be attributed to a story');
});

test('each layer that registers, restricts or withdraws actually records', () => {
    const expected = {
        'publication/ptc.js': 'ptc',
        'publication/registrar.js': 'replace',
        'publication/reentry.js': 'replace',
        'publication/native.js': 'native',
        'projections/native/runtime.js': 'native',
        'official-tool-hiding.js': 'deny',
        'legacy/host.js': 'deny',
        'discovery/controller.js': 'discovery',
        'execution/monitored.js': 'execution',
        'kernel/result-lifecycle.js': 'kernel',
        'components/panel/index.js': 'ui',
        'components/tui/index.js': 'ui',
        'config-updates.js': 'config',
        'prompt-injection/index.js': 'prompt',
        'session-shells.js': 'shell',
    };
    for (const [file, layer] of Object.entries(expected)) {
        const source = read(file);
        assert.ok(source.includes('publicationRecord({'), file + ' records nothing');
        assert.ok(source.includes("layer: '" + layer + "'"), file + ' does not name its layer ' + layer);
    }
});

test('the failure classes an operator needs are the ones written', () => {
    const reasonOf = (file, fragment) => {
        const source = read(file);
        const at = source.indexOf(fragment);
        assert.ok(at > 0, fragment + ' is missing from ' + file);
        const call = source.slice(at, source.indexOf('});', at));
        const found = /reason: '([a-z-]+)'/u.exec(call);
        return found ? found[1] : undefined;
    };
    const registrar = read('publication/registrar.js');
    // Every refusal branch passes its reason into one helper, so the class is the argument.
    assert.ok(registrar.includes("const kind = reason === 'no-match' ? 'skip' : 'error';"), 'the ordinary empty-table answer is a skip, not a fault');
    for (const reason of ['no-match', 'dispatch-mismatch', 'grant-absent', 'predicate-failed'])
        assert.ok(registrar.includes("noteRefusal('" + reason + "'"), 'the ' + reason + ' branch names its reason');
    assert.equal(reasonOf('discovery/controller.js', "site: 'discovery:worker'"), 'worker-absent');
    assert.equal(reasonOf('execution/monitored.js', "site: 'execution:job'"), 'job-admission');
    assert.equal(reasonOf('components/tui/index.js', "site: 'tui:panel'"), 'declined');
    assert.equal(reasonOf('config-updates.js', "site: 'config:save'"), 'save-failed');
    assert.equal(reasonOf('prompt-injection/index.js', "site: 'prompt:tail'"), 'duplicate');
    assert.ok(read('publication/registrar.js').includes("site: 'registrar:cleanup'"), 'a cleanup failure is written, not just thrown');
    assert.ok(read('publication/ptc.js').includes("site: 'ptc:detach'"), 'a deliberate withdrawal is written, not just dropped');
});

test('every class the code asks the ledger to write is accepted', () => {
    const files = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const full = path.join(dir, name);
            if (statSync(full).isDirectory())
                walk(full);
            else if (name.endsWith('.js'))
                files.push(full);
        }
    };
    walk(path.join(root, 'lib'));
    const dropped = [];
    const dynamic = [];
    for (const file of files) {
        const source = readFileSync(file, 'utf8');
        let at = source.indexOf('publicationRecord({');
        while (at >= 0) {
            const open = source.indexOf('(', at);
            let depth = 0;
            let index = open;
            for (; index < source.length; index += 1) {
                if (source[index] === '(')
                    depth += 1;
                else if (source[index] === ')' && --depth === 0)
                    break;
            }
            const body = source.slice(open + 1, index);
            const literal = /reason: '([a-z-]+)'/u.exec(body);
            const forwards = /(?:^|[{,\s])reason(?:\s*,|\s*\})/u.test(body);
            const where = path.relative(root, file).split(path.sep).join('/');
            if (literal) {
                if (!REASONS.includes(literal[1]))
                    dropped.push(where + ' → ' + literal[1]);
            }
            else if (forwards)
                dynamic.push(where);
            at = source.indexOf('publicationRecord({', index);
        }
    }
    assert.deepEqual(dropped, [], 'a class the ledger refuses is a row lost without a trace');
    // The one call site that forwards a reason by variable is registrar's helper; every class it
    // can be handed has to be enumerated too, or that whole branch writes nothing.
    assert.deepEqual([...new Set(dynamic)], ['lib/publication/registrar.js'], 'only the refusal helper forwards a variable');
    const forwarded = [...read('publication/registrar.js').matchAll(/noteRefusal\('([a-z-]+)'/gu)].map((hit) => hit[1]);
    assert.deepEqual(forwarded.sort(), ['dispatch-mismatch', 'grant-absent', 'no-match', 'predicate-failed']);
    for (const reason of forwarded)
        assert.ok(REASONS.includes(reason), reason + ' must be an enumerated class');
});

test('an admission refusal is recorded once per reason and session', () => {
    const source = read('publication/registrar.js');
    assert.ok(source.includes('const notedRefusals = new Set()'), 'refusals are deduplicated');
    assert.ok(source.includes('if (notedRefusals.has(key))'), 'the second identical refusal writes nothing');
    const predicate = source.slice(source.indexOf('const admission = (activation) =>'), source.indexOf('admissions.set(next, admission)'));
    assert.ok(!predicate.includes('throw'), 'the predicate answers, it does not raise');
    assert.ok(predicate.includes("noteRefusal('no-match'") && predicate.includes("noteRefusal('grant-absent'"), 'both silent branches of the old predicate now say why');
});

test('the sink is never awaited: logging cannot delay or fail a publication', () => {
    for (const file of libSources()) {
        const source = readFileSync(file, 'utf8');
        assert.ok(!source.includes('await publicationRecord('), path.relative(root, file) + ' awaits the sink');
        assert.ok(!source.includes('try {\n            publicationRecord('), path.relative(root, file) + ' guards the sink locally instead of relying on it');
    }
});

// --- timing: a slow pass explains later slowness ----------------------------

test('a slow pass is written with its duration, and a duration must be a number', () => {
    const target = path.join(scratch(), 'pub.jsonl');
    const log = createPublicationLog({ target });
    assert.equal(log.record({ kind: 'timing', layer: 'replace', site: 'registrar:refresh', action: 'pass', durationMs: 137, tools: 2 }), true);
    const [entry] = lines(target);
    assert.equal(entry.kind, 'timing');
    assert.equal(entry.durationMs, 137);
    const refused = path.join(scratch(), 'refused.jsonl');
    const strict = createPublicationLog({ target: refused });
    assert.equal(strict.record({ kind: 'timing', layer: 'replace', site: 'registrar:refresh' }), false, 'timing without a duration would be unreadable');
    assert.equal(strict.record({ kind: 'timing', layer: 'replace', site: 'registrar:refresh', durationMs: '137' }), false, 'a string duration would make rows incomparable');
    assert.equal(strict.record({ kind: 'timing', layer: 'replace', site: 'registrar:refresh', durationMs: -1 }), false, 'a negative duration is a bug, not a measurement');
    assert.equal(existsSync(refused), false);
});

test('both hot passes time themselves and only speak when slow', () => {
    const registrar = read('publication/registrar.js');
    assert.ok(registrar.includes('const TIMED_REFRESH_MS = 50'), 'the threshold lives with the pass');
    assert.ok(registrar.includes('const started = Date.now();'), 'the clock starts before the work');
    assert.ok(registrar.includes("kind: 'timing', layer: 'replace', site: 'registrar:refresh'"), 'the refresh writes its own line');
    assert.ok(registrar.indexOf('const started = Date.now();') < registrar.indexOf('busy = true;'), 'the pass body runs after the clock starts');
    const shells = read('session-shells.js');
    assert.ok(shells.includes('const TIMED_RECONCILE_MS = 50'), 'the shell pass has its own threshold');
    assert.ok(shells.includes('reconcilePass(refreshDefinitions);'), 'the wrapper delegates instead of duplicating the body');
    assert.ok(/if \(took >= TIMED_RECONCILE_MS\)/.test(shells), 'a fast pass writes nothing');
    const wrapper = shells.slice(shells.indexOf('const reconcile = (refreshDefinitions = false) =>'), shells.indexOf('const reconcilePass = (refreshDefinitions = false) =>'));
    assert.ok(wrapper.includes('finally'), 'a throwing pass still records its cost');
    assert.ok(!wrapper.includes('record('), 'timing uses the sink directly, not the layered helper');
});

test('the teaching examples never return an undefined value', () => {
    const guidance = readFileSync(path.join(root, 'docs/batching-guidance-reference.md'), 'utf8');
    const returns = guidance.split(NL).filter(line => /^\s*return \{|^\s*manifestLines:|^\s*dirs:|^\s*src:|^\s*loaded:|^\s*context:/.test(line));
    assert.ok(returns.length >= 6, 'the examples are still there');
    for (const line of returns) {
        const risky = /\?\.\w/.test(line) && !/\?\? /.test(line);
        assert.ok(!risky, 'an optional chain reaching a return value needs a default: ' + line.trim());
    }
});