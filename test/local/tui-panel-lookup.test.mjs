// L15: apply() learned its own panel id with panels.list().find(...), unguarded. A host whose
// list() is missing, throws, or returns something that is not an array took the whole panel down
// after registration had already succeeded — and because the throw happened before ctx.effect(),
// the store, the attention store and the registration's disposer were never wired to unload.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// A declined panel registration is a real finding, so the code records it — into whatever sink
// the environment names. Left alone, every run of this file appended a "tui:panel declined" line
// to the operator's own publication ledger, where it read as a production fault (F-CLEANUP).
process.env.DSH_OPS_PUBLICATION_LOG = join(mkdtempSync(join(tmpdir(), 'dsh-ops-tui-panel-')), 'publication.jsonl');
const { apply, overviewPanelId } = await import('../../lib/components/tui/index.js');

// The retired-row guard would otherwise return before apply() does anything; this is the
// switch the module documents for exactly this purpose.
process.env.DSH_OPS_LEGACY_ROWS = '1';

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

const host = (panels) => {
    const log = [];
    const effects = [];
    const badges = [];
    let declined = false;
    const ctx = {
        config: () => ({}),
        get: (name) => name === 'tuiPanels' ? { ...panels,
            badge: (id, value) => badges.push([id, value]) } : undefined,
        logger: { warn: (message) => log.push(message) },
        on: () => {},
        effect: (factory) => { effects.push(factory); return () => {}; },
        root: { get: () => undefined },
    };
    return { ctx, log, effects, badges };
};

const registration = (dispose) => ({ register: () => dispose });

console.log('a host that cannot name the panel still gets one');
for (const [label, panels] of [
    ['list() is missing', registration(() => {})],
    ['list() throws', { ...registration(() => {}), list: () => { throw new Error('no such api'); } }],
    ['list() returns a non-array', { ...registration(() => {}), list: () => ({ id: 'dsh-ops:overview' }) }],
    ['list() returns an empty array', { ...registration(() => {}), list: () => [] }],
]) {
    const { ctx, log, effects } = host(panels);
    let threw;
    try {
        apply(ctx, {});
    }
    catch (error) {
        threw = error;
    }
    check(`${label}: apply() does not throw`, threw === undefined, threw?.message);
    check(`${label}: the panel still unloads with the row`, effects.length === 1);
    check(`${label}: the operator is told the badge is off`,
        log.some(message => message.includes('unread badge stays off')), log.join(' | '));
}

console.log('a host that names the panel gets no complaint');
{
    const { ctx, log, effects } = host({ ...registration(() => {}), list: () => [{ id: 'other' }, { id: 'host:overview' }] });
    apply(ctx, {});
    check('the panel id is accepted silently', !log.some(message => message.includes('unread badge')));
    check('the panel unloads with the row', effects.length === 1);
}

console.log('a declined registration is unchanged');
{
    const { ctx, log, effects } = host({ register: () => undefined });
    apply(ctx, {});
    check('nothing is wired for unload', effects.length === 0);
    check('the existing warning is kept', log.some(message => message.includes('registration was declined')));
}

console.log('overviewPanelId reads only what it can trust');
{
    check('no service', overviewPanelId(undefined) === undefined);
    check('no list()', overviewPanelId({}) === undefined);
    check('list() throwing', overviewPanelId({ list: () => { throw new Error('x'); } }) === undefined);
    check('list() returning a string', overviewPanelId({ list: () => 'dsh-ops:overview' }) === undefined);
    check('an empty list', overviewPanelId({ list: () => [] }) === undefined);
    check('an entry without an id', overviewPanelId({ list: () => [{ id: null }, { id: 'host:overview' }] }) === 'host:overview');
    check('a panel that is not ours', overviewPanelId({ list: () => [{ id: 'host:other' }] }) === undefined);
    check('the host prefix is preserved', overviewPanelId({ list: () => [{ id: 'abc:overview' }] }) === 'abc:overview');
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
