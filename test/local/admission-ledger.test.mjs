import assert from 'node:assert/strict';
import path from 'node:path';
import { admissionEntry, admissionTarget, ledgerFor, openAdmissionLedger, surfaceCost, ADMISSION_LEDGER_ENV, ADMISSION_LEDGER_LIMIT } from '../../lib/integration/admission-ledger.js';

const results = [];
const check = (name, run) => {
    try {
        run();
        results.push({ name, ok: true });
        console.log('ok   ' + name);
    }
    catch (error) {
        results.push({ name, ok: false, error: String(error && error.message || error) });
        console.log('FAIL ' + name + ' | ' + String(error && error.message || error));
    }
};
const sink = () => {
    const lines = [];
    return { lines, write: (line) => { lines.push(line); } };
};

// The ledger is an experiment: with no sink named, nothing may be opened.
check('no environment value opens no ledger', () => {
    assert.equal(admissionTarget({}), undefined);
    assert.equal(openAdmissionLedger({ env: {} }), undefined);
});
check('disabled spellings stay off', () => {
    for (const value of ['', '   ', '0', 'false'])
        assert.equal(admissionTarget({ [ADMISSION_LEDGER_ENV]: value }), undefined, JSON.stringify(value));
});
check('the enabled default lands under the DSH home', () => {
    const target = admissionTarget({ [ADMISSION_LEDGER_ENV]: '1', DSH_HOME: path.join('C:', 'home') });
    assert.ok(target.startsWith(path.join('C:', 'home', 'dsh-ops', 'admission')), target);
    assert.ok(target.endsWith('.jsonl'), target);
});
check('an explicit path is honoured, and a relative one is resolved', () => {
    assert.equal(admissionTarget({ [ADMISSION_LEDGER_ENV]: path.join('C:', 'tmp', 'a.jsonl') }), path.join('C:', 'tmp', 'a.jsonl'));
    assert.ok(path.isAbsolute(admissionTarget({ [ADMISSION_LEDGER_ENV]: 'relative.jsonl' })));
});

// The record shape is closed: a caller cannot widen it.
check('the entry drops unknown fields', () => {
    const entry = admissionEntry({ kind: 'activation', official: 'read', args: { path: 'C:/secret' }, message: 'hi', path: 'C:/secret' });
    assert.deepEqual(Object.keys(entry).sort(), ['at', 'kind', 'official']);
    assert.equal(JSON.stringify(entry).includes('secret'), false);
});
check('a scope is reduced to a short digest', () => {
    const entry = admissionEntry({ kind: 'activation', scope: 'session-abcdef0123456789' });
    assert.equal(entry.scope.length, 12);
    assert.match(entry.scope, /^[a-f0-9]{12}$/u);
    assert.equal(entry.scope.includes('session'), false);
});
check('non-boolean flags are dropped rather than coerced', () => {
    const entry = admissionEntry({ kind: 'activation', advertised: 'yes', admitted: 1 });
    assert.equal('advertised' in entry, false);
    assert.equal('admitted' in entry, false);
});

// One line per decision, always valid JSON.
check('each decision is one JSON line', () => {
    const io = sink();
    const ledger = openAdmissionLedger({ target: 'x.jsonl', write: io.write });
    assert.equal(ledger.record({ kind: 'activation', official: 'read', advertised: false, admitted: true }), true);
    assert.equal(ledger.record({ kind: 'activation', official: 'glob' }), true);
    assert.equal(io.lines.length, 2);
    for (const line of io.lines) {
        assert.ok(line.endsWith('\n'));
        assert.equal(line.split('\n').length, 2);
        JSON.parse(line);
    }
});
check('counters track the bytes actually written', () => {
    const io = sink();
    const ledger = openAdmissionLedger({ target: 'x.jsonl', write: io.write });
    ledger.record({ kind: 'activation', official: 'read' });
    assert.equal(ledger.counters.written, Buffer.byteLength(io.lines[0]));
});

// A failing sink must never disturb the decision it observes.
check('a throwing writer is counted, not raised', () => {
    const ledger = openAdmissionLedger({ target: 'x.jsonl', write: () => { throw new Error('disk gone'); } });
    assert.equal(ledger.record({ kind: 'activation' }), false);
    assert.equal(ledger.counters.failed, 1);
});
check('an unserialisable payload is counted, not raised', () => {
    const io = sink();
    const ledger = openAdmissionLedger({ target: 'x.jsonl', write: io.write });
    const circular = {};
    circular.self = circular;
    assert.equal(ledger.record({ kind: 'activation', official: circular }), false);
    assert.equal(ledger.counters.failed, 1);
    assert.equal(io.lines.length, 0);
});
check('the size limit stops writing instead of growing the file', () => {
    const io = sink();
    const first = openAdmissionLedger({ target: 'x.jsonl', write: io.write }).record({ kind: 'activation', official: 'read' });
    assert.equal(first, true);
    const tight = openAdmissionLedger({ target: 'x.jsonl', limit: 40, write: io.write });
    assert.equal(tight.record({ kind: 'activation', official: 'read' }), false);
    assert.equal(tight.counters.full, true);
    assert.equal(tight.record({ kind: 'activation', official: 'glob' }), false);
    assert.equal(io.lines.length, 1);
});
check('the default limit is the documented ceiling', () => {
    assert.equal(ADMISSION_LEDGER_LIMIT, 8 * 1024 * 1024);
});

// The one signal #794 needs: an official tool kept in the surface while its counterpart is refused.
check('a divergence is readable from the record', () => {
    const io = sink();
    const ledger = openAdmissionLedger({ target: 'x.jsonl', write: io.write });
    ledger.record({ kind: 'dispatch', official: 'read', counterpart: 'ops_inspect_local_file', advertised: true, admitted: false, reason: 'read->inspect_local_file' });
    const entry = JSON.parse(io.lines[0]);
    assert.equal(entry.advertised && !entry.admitted, true);
    assert.equal(entry.reason, 'read->inspect_local_file');
});

// Per-context reuse keeps one sink; a non-object scope opens nothing.
check('ledgerFor caches per context and honours the switch', () => {
    assert.equal(ledgerFor(undefined, 'ptc'), undefined);
    const ctx = {};
    const saved = process.env[ADMISSION_LEDGER_ENV];
    delete process.env[ADMISSION_LEDGER_ENV];
    assert.equal(ledgerFor(ctx, 'ptc'), undefined);
    assert.equal(ledgerFor(ctx, 'ptc'), undefined);
    if (saved === undefined)
        delete process.env[ADMISSION_LEDGER_ENV];
    else
        process.env[ADMISSION_LEDGER_ENV] = saved;
});


// The desktop app is launched without environment control: a marker file is the switch.
check('a marker file opens the ledger without an environment value', () => {
    const target = admissionTarget({ DSH_HOME: path.join('C:', 'marker') }, { exists: () => true });
    assert.ok(target.startsWith(path.join('C:', 'marker', 'dsh-ops', 'admission')), target);
    assert.ok(target.endsWith('.jsonl'), target);
});
check('an absent marker keeps the ledger closed', () => {
    assert.equal(admissionTarget({}, { exists: () => false }), undefined);
});
check('an explicit off spelling beats a present marker', () => {
    assert.equal(admissionTarget({ [ADMISSION_LEDGER_ENV]: '0' }, { exists: () => true }), undefined);
});

// Cost decomposition for #794 step 4: the surface the decision was made over, in bytes.
check('surfaceCost measures the definitions it is given', () => {
    const cost = surfaceCost([{ name: 'read', schema: { type: 'object' } }, { name: 'glob' }]);
    assert.equal(cost.tools, 2);
    assert.equal(cost.bytes, Buffer.byteLength(JSON.stringify({ name: 'read', schema: { type: 'object' } })) + Buffer.byteLength(JSON.stringify({ name: 'glob' })));
    assert.equal(cost.unmeasured, 0);
});
check('surfaceCost refuses a non-list and counts what it cannot measure', () => {
    assert.equal(surfaceCost(undefined), undefined);
    const circular = {};
    circular.self = circular;
    const cost = surfaceCost([{ name: 'ok' }, { bad: circular }]);
    assert.equal(cost.tools, 2);
    assert.equal(cost.unmeasured, 1);
});
check('a record carries the measured cost and drops non-integers', () => {
    const entry = admissionEntry({ kind: 'activation', tools: 3, bytes: 1200, unmeasured: 0 });
    assert.deepEqual([entry.tools, entry.bytes, entry.unmeasured], [3, 1200, 0]);
    assert.equal('bytes' in admissionEntry({ kind: 'activation', bytes: '1200' }), false);
});
const failed = results.filter((entry) => !entry.ok);
console.log('admission-ledger: ' + (results.length - failed.length) + '/' + results.length + ' checks passed');
process.exitCode = failed.length === 0 ? 0 : 1;
