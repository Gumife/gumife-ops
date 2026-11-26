import assert from 'node:assert/strict';
import { CAPABILITIES, capability, capabilitySchemaChars, schemaCostChars, SDK_CAPABILITIES } from '../../lib/capabilities/registry.js';
import { sdkDefinition } from '../../lib/projections/ptc/loader.js';

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log('ok ' + name); };

// The figure the model pays must be the figure the catalogue serialises. Comparing
// against the same expression, not a pasted number, keeps this true across versions.
check('the published cost equals the serialised catalogue entry', () => {
    for (const entry of CAPABILITIES) {
        const want = JSON.stringify({ n: entry.rawName, d: entry.description, p: entry.parameters, o: entry.output }).length;
        assert.equal(capabilitySchemaChars(entry.rawName), want, entry.rawName);
    }
});

check('a five-name load is priced as the sum of its names', () => {
    const names = ['result', 'grep', 'read_table', 'batch', 'glob'];
    const sum = names.reduce((n, name) => n + capabilitySchemaChars(name), 0);
    assert.equal(schemaCostChars(names), sum);
    assert.ok(sum > 15000, 'a five-name load should be visible as a five-digit cost');
});

check('naming the same API twice charges it once', () => {
    assert.equal(schemaCostChars(['grep', 'grep', 'grep']), capabilitySchemaChars('grep'));
});

check('an unknown name is free and silent', () => {
    assert.equal(capabilitySchemaChars('no_such_api'), 0);
    assert.equal(schemaCostChars(['no_such_api']), 0);
});

check('the loader description carries live figures, not literals', () => {
    const allowed = ['result', 'grep', 'stat'];
    const text = sdkDefinition(allowed, async () => ({})).description;
    for (const name of allowed) assert.ok(text.includes(name + ' ' + capabilitySchemaChars(name)), name);
    assert.ok(text.includes('all 3 names together ' + schemaCostChars(allowed)));
    assert.match(text, /resident for the session/);
});

check('the receipt publishes costChars as an optional field', () => {
    const output = SDK_CAPABILITIES[0].output;
    assert.ok(output.properties.costChars, 'costChars must be declared');
    assert.equal(output.required.includes('costChars'), false, 'older receipts stay valid without it');
});

check('the cost note pays for itself only once', () => {
    // Recorded so a future edit that lengthens the loader cannot grow the resident
    // prompt silently: the note is the only part of load_sdk that ships every turn.
    assert.ok(capabilitySchemaChars('load_sdk') < 1400, 'load_sdk schema stays under 1,400 characters');
});

console.log('summary pass=' + passed);
