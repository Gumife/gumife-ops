import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { ptcVisibility } from '../../lib/publication/replacements.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(here, '..', '..', rel), 'utf8');
const PTC = read('lib/publication/ptc.js');
const REPLACEMENTS = read('lib/publication/replacements.js');
const MOUNT = read('lib/consumer/mount.js');
const INTEGRATION = read('lib/integration/index.js');

const RAW = 'read';
const servedSet = (...names) => new Set(names);
const block = (text, start, end) => {
    const at = text.indexOf(start);
    assert.notEqual(at, -1, `missing ${start}`);
    const to = text.indexOf(end, at + start.length);
    assert.notEqual(to, -1, `unterminated ${start}`);
    return text.slice(at, to);
};

test('a failed probe keeps the official tool', () => {
    assert.deepEqual(ptcVisibility({ probeFailed: true, isPtc: true, served: servedSet(RAW), raw: RAW, published: {}, admitted: true }),
        { keep: true, state: 'probe-failed' });
});

test('a failed probe decides nothing, not even a native presentation', () => {
    assert.deepEqual(ptcVisibility({ probeFailed: true, isPtc: false, served: undefined, raw: RAW, published: undefined, admitted: false }),
        { keep: true, state: 'probe-failed' });
});

test('a native presentation leaves the native path alone', () => {
    assert.equal(ptcVisibility({ probeFailed: false, isPtc: false, served: servedSet(RAW), raw: RAW, published: {}, admitted: true }), undefined);
});

test('an unattached publisher keeps every official tool', () => {
    assert.deepEqual(ptcVisibility({ probeFailed: false, isPtc: true, served: undefined, raw: RAW, published: {}, admitted: true }),
        { keep: true, state: 'unattached' });
});

test('a name outside the served pool stays official', () => {
    assert.deepEqual(ptcVisibility({ probeFailed: false, isPtc: true, served: servedSet('glob'), raw: RAW, published: {}, admitted: true }),
        { keep: true, state: 'not-servable' });
});

test('a served name without a registered counterpart stays official', () => {
    assert.deepEqual(ptcVisibility({ probeFailed: false, isPtc: true, served: servedSet(RAW), raw: RAW, published: undefined, admitted: false }),
        { keep: true, state: 'counterpart-missing' });
});

test('a served, published name without a live admission stays official', () => {
    assert.deepEqual(ptcVisibility({ probeFailed: false, isPtc: true, served: servedSet(RAW), raw: RAW, published: {}, admitted: false }),
        { keep: true, state: 'counterpart-missing' });
});

test('only a served, published, admitted name hides the official tool', () => {
    assert.deepEqual(ptcVisibility({ probeFailed: false, isPtc: true, served: servedSet(RAW), raw: RAW, published: {}, admitted: true }),
        { keep: false, state: 'hidden' });
});

test('a truthy admission is not an admission', () => {
    for (const admitted of ['true', 1, {}, undefined, null])
        assert.equal(ptcVisibility({ probeFailed: false, isPtc: true, served: servedSet(RAW), raw: RAW, published: {}, admitted }).keep, true, String(admitted));
});

test('the publisher answers "unknown" before it owns the agent', () => {
    assert.match(PTC, /return \{ servable: \(\) => undefined, isPtc: async \(\) => false \};/u);
});

test('loading the SDK does not change what the publisher serves', () => {
    const body = block(PTC, 'servable = (agent) =>', '\n        };');
    assert.ok(!body.includes('selected'), body);
    assert.match(body, /permitted\(agent, api\)/u);
});

test('both accessors are optional so an early return cannot throw', () => {
    assert.match(PTC, /return \{\s*servable: \(agent\) => servable\?\.\(agent\),\s*isPtc: \(activation\) => \(presentation \? presentation\(activation\) : Promise\.resolve\(false\)\),\s*\};/u);
});

test('the replacement layer asks the publisher before hiding', () => {
    assert.match(REPLACEMENTS, /if \(ptc !== undefined && Object\.hasOwn\(RAW_OFFICIAL_REPLACEMENTS, official\)\)/u);
    assert.match(REPLACEMENTS, /ptcVisibility\(\{ probeFailed, isPtc: isPtcNow, served, raw, published, admitted: liveAdmission \}\)/u);
    assert.match(REPLACEMENTS, /admitted: verdict\.keep \? undefined : false, reason: `ptc-\$\{verdict\.state\}`/u);
});

test('a failing probe keeps official tools and warns once per agent', () => {
    const branch = block(REPLACEMENTS, 'if (ptc !== undefined', 'const replacement = tools.get(counterpart');
    assert.match(branch, /catch \(error\)/u);
    assert.match(branch, /probeFailed = true;/u);
    assert.match(branch, /if \(!probeFailures\.has\(activation\.agent\)\)/u);
    assert.match(branch, /probeFailures\.add\(activation\.agent\)/u);
    assert.match(branch, /PTC presentation probe failed for/u);
});

test('the probe runs once per activation, not once per name', () => {
    assert.match(REPLACEMENTS, /const ptcPresentation = new WeakMap\(\);/u);
    assert.match(REPLACEMENTS, /pending = ptc\.isPtc\(activation\);/u);
});

test('the consumer hands the publisher to the replacement layer', () => {
    assert.match(MOUNT, /let ptcPublication;/u);
    assert.match(MOUNT, /ptcPublication = mountPtc\(ctx,/u);
    assert.match(MOUNT, /keepOfficial: \(\) => bashUnavailable, ptc: ptcPublication \}\);/u);
});

test('an external PTC preset hides its replaced file tools', () => {
    const line = INTEGRATION.split('\n').find(l => l.includes('replacementTargets(config.replaceOfficial'));
    assert.ok(line, 'no replacementTargets call found');
    assert.ok(!line.includes('presentation'), line);
    assert.ok(line.includes('config.replaceOfficial && config.files'), line);
});
