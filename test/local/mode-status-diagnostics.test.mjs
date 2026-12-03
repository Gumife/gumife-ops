import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { admitsMode } from '../../lib/integration/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(here, '..', '..', rel), 'utf8');
const INTEGRATION = read('lib/integration/index.js');
const INDEX = read('lib/index.js');

test('this mode row admits its own plain sessions', () => {
    assert.equal(admitsMode('minimal', undefined, 'minimal'), true);
    assert.equal(admitsMode('cordis', undefined, 'cordis'), true);
});

test('another built-in mode is not admitted by this row', () => {
    assert.equal(admitsMode('minimal', undefined, 'standard'), false);
    assert.equal(admitsMode('minimal', undefined, 'cordis'), false);
});

test('an external preset row answers first', () => {
    assert.equal(admitsMode('minimal', {}, 'minimal'), false);
    assert.equal(admitsMode('minimal', { preset: 'mine' }, 'minimal'), false);
});

test('a session with no mode is not admitted', () => {
    assert.equal(admitsMode('minimal', undefined, undefined), false);
    assert.equal(admitsMode('minimal', undefined, null), false);
});

test('the diagnosis mount settles after the synchronous apply returns', () => {
    const at = INTEGRATION.indexOf('export async function mountModeDiagnostics');
    assert.notEqual(at, -1, 'mountModeDiagnostics is exported');
    const body = INTEGRATION.slice(at, INTEGRATION.indexOf('export function integration(', at));
    const settle = body.indexOf('await Promise.resolve()');
    const mount = body.indexOf('mountDiagnostics(ctx,');
    assert.ok(settle !== -1, 'the fiber resolves asynchronously');
    assert.ok(mount > settle, 'the mount happens after the asynchronous settle');
});

test('the built-in mode loop awaits the diagnosis mount', () => {
    const at = INDEX.indexOf('dsh-ops/consumer-${mode}');
    assert.notEqual(at, -1, 'the mode loop exists');
    const loop = INDEX.slice(at, INDEX.indexOf('for (const row of Object.values', at));
    assert.match(loop, /async apply\(ctx\)/u);
    assert.match(loop, /await mountModeDiagnostics\(ctx, mode\);/u);
    assert.ok(loop.indexOf('applyResolvedMode(') < loop.indexOf('mountModeDiagnostics('), 'the consumer mounts before the diagnosis');
});

test('the external preset row keeps its own diagnosis gate', () => {
    const at = INTEGRATION.indexOf('export async function mountIntegration');
    const body = INTEGRATION.slice(at, INTEGRATION.indexOf('export function admitsMode'));
    assert.match(body, /mountDiagnostics\(ctx, gate\);/u);
});

test('both halves of the gate are written out', () => {
    assert.match(INTEGRATION, /integration === undefined && agentMode === mode/u);
});
