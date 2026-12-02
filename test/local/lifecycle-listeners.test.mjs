/**
 * A host lifecycle listener must never reject.
 *
 * `agent/created` runs inside the host's serial creation dispatch, which awaits every
 * listener and catches nothing: one rejection aborts the creation of that agent and
 * starves every listener queued behind it. `agent/disposed` is emitted with no waiter,
 * so a rejection there becomes an unhandled rejection and the boot watchdog exits the
 * process. Neither event is a place to throw, so the helper is tested as a function
 * and every registration in lib/ must either route through it or carry its own reason
 * for being safe.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { containListener } from '../../lib/lifecycle/contain.js';

const LIB = fileURLToPath(new URL('../../lib/', import.meta.url));
const ROOT = path.dirname(LIB);
const LIFECYCLE = /ctx\.on\('agent\/(created|disposed)'/u;

/** Registrations that do not call the helper, each with the reason it cannot reject. */
const AUDITED = new Map([
    ['lib/legacy/host.js|agent/created', 'hide() wraps the whole registration in try/catch'],
    ['lib/legacy/host.js|agent/disposed', 'the disposal lift is wrapped in try/catch'],
    ['lib/official-tool-hiding.js|agent/created', 'reconcile() catches every per-plan failure'],
    ['lib/official-tool-hiding.js|agent/disposed', 'clear() disposes each lift through safeDispose()'],
    ['lib/publication/native.js|agent/created', 'the awaited ready already carries .catch(() => {})'],
    ['lib/publication/native.js|agent/disposed', 'detach() schedules dispose with its own .catch()'],
    ['lib/publication/ptc.js|agent/created', 'attachSafely() catches and reports the failure'],
    ['lib/publication/replacements.js|agent/created', 'refresh() catches and reports the action'],
    ['lib/publication/replacements.js|agent/disposed', 'retire() wraps lift() in try/catch'],
    ['lib/projections/native/read-dedup.js|agent/disposed', 'forget() only clears local collections'],
    ['lib/session-shells.js|agent/disposed', 'detach() handles its own deferred rejection'],
    ['lib/settings/config-guard.js|agent/created', 'attach() is a try/catch around register()'],
]);

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory())
        return walk(full);
    return entry.name.endsWith('.js') ? [full] : [];
});

const eventOf = (line) => line.includes('agent/created') ? 'agent/created' : 'agent/disposed';

/** Every registration line in one file that neither contains itself nor is audited. */
const violations = (rel, text) => text.split('\n').flatMap(line => {
    if (!LIFECYCLE.test(line) || line.includes('containListener('))
        return [];
    return AUDITED.has(`${rel}|${eventOf(line)}`) ? [] : [line.trim()];
});

test('the helper returns the listener result and contains the failure', async () => {
    const seen = [];
    const listener = containListener('site:ok', (error, label, args) => seen.push([error.message, label, args.length]), async (value) => value * 2);
    assert.equal(await listener(21), 42);
    assert.deepEqual(seen, []);
    assert.equal(await containListener('site:sync', () => {}, () => undefined)(), undefined, 'a sync listener resolves through await');
    assert.equal(await containListener('site:sync', () => {}, () => 7)(), 7);
});

test('the helper reports the failure instead of rethrowing it', async () => {
    const seen = [];
    const listener = containListener('site:boom', (error, label, args) => seen.push({ message: error.message, label, args }), async () => { throw new Error('nope'); });
    assert.equal(await listener('a', 'b'), undefined);
    assert.deepEqual(seen, [{ message: 'nope', label: 'site:boom', args: ['a', 'b'] }]);
});

test('a failing reporter cannot resurrect the rejection', async () => {
    const listener = containListener('site:both', () => { throw new Error('reporter failed too'); }, async () => { throw new Error('original'); });
    assert.equal(await listener(), undefined);
    assert.equal(await containListener('site:none', undefined, () => { throw 'plain string'; })(), undefined, 'a non-Error throw is contained as well');
    assert.equal(await containListener('site:none', null, async () => { throw new Error('x'); })(), undefined, 'a null reporter is tolerated');
});

test('the audit catches a bare registration and accepts a contained one', () => {
    assert.deepEqual(violations('lib/x.js', "ctx.on('agent/created', async ({ agent }) => { await attach(agent); });"), ["ctx.on('agent/created', async ({ agent }) => { await attach(agent); });"]);
    assert.deepEqual(violations('lib/x.js', "ctx.on('agent/created', containListener('x', r, async ({ agent }) => { await attach(agent); }));"), []);
    assert.deepEqual(violations('lib/x.js', "ctx.on('agent/disposed', ({ agent }) => detach(agent));"), ["ctx.on('agent/disposed', ({ agent }) => detach(agent));"]);
});

test('every lifecycle registration in lib is contained or audited', () => {
    const problems = [];
    for (const file of walk(LIB)) {
        const rel = path.relative(ROOT, file).split(path.sep).join('/');
        for (const line of violations(rel, readFileSync(file, 'utf8')))
            problems.push(`${rel}: ${line}`);
    }
    assert.deepEqual(problems, []);
});

test('every audited registration still exists and has not moved to the helper', () => {
    for (const key of AUDITED.keys()) {
        const [rel, event] = key.split('|');
        const registrations = readFileSync(path.join(ROOT, rel), 'utf8').split('\n')
            .filter(line => LIFECYCLE.test(line) && eventOf(line) === event);
        assert.ok(registrations.length > 0, `${key} no longer registers ${event}`);
        assert.ok(registrations.some(line => !line.includes('containListener(')), `${key} now uses the helper; drop it from AUDITED`);
    }
});

test('the helper is the only place that decides containment', () => {
    const helper = readFileSync(path.join(ROOT, 'lib/lifecycle/contain.js'), 'utf8');
    assert.ok(helper.includes('catch (error)'), 'the helper still catches');
    assert.equal(violations('lib/lifecycle/contain.js', helper).length, 0);
});
