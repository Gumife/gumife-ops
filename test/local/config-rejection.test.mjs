import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigError } from '../../lib/config-error.js';
import { effectiveMode, resolveMergedConfig } from '../../lib/settings/merged.js';
import { resolveModeConfig } from '../../lib/presets/config.js';
import { PTC_LOADABLE_TOOLS, parsePtcConfig } from '../../lib/ptc/config.js';

// A rejected row must arrive as a ConfigError, because that is the only class `apply` turns into a
// notice. Two holes let other exceptions through: a preset envelope whose `options:` body was null
// threw a TypeError while being destructured (M7), and a mode config that re-enters as its own
// resolved slice was never validated, so its validator's plain Errors escaped mid-mount (M8).

// The ledger sink is on by default; point it at a temp file so a test never appends to the real one.
const ledger = join(mkdtempSync(join(tmpdir(), 'dsh-ops-config-rejection-')), 'ledger.jsonl');
process.env.DSH_OPS_PUBLICATION_LOG = ledger;
const { apply } = await import('../../lib/index.js');

const message = (run) => {
    try {
        run();
    }
    catch (error) {
        return error;
    }
    throw new Error('expected a throw');
};

test('a preset envelope with a null options body is a ConfigError naming the preset (M7)', () => {
    const error = message(() => resolveMergedConfig({ presets: { mine: { options: null } } }));
    assert.ok(error instanceof ConfigError, 'must be a ConfigError, not a TypeError');
    assert.match(error.message, /presets\.mine\.options must be an object/);
});

test('a scalar options body is refused the same way (M7)', () => {
    for (const body of ['text', 7, true, ['a']]) {
        const error = message(() => resolveMergedConfig({ presets: { mine: { options: body } } }));
        assert.ok(error instanceof ConfigError, 'body ' + JSON.stringify(body));
    }
});

test('a well-formed envelope still unwraps, and the map key stays the identity (M7)', () => {
    const resolved = resolveMergedConfig({ presets: { mine: { options: { promptPolicy: true, preset: 'someone-else' } } } });
    assert.equal(resolved.presets.mine.options.promptPolicy, true);
    assert.equal(resolved.presets.mine.options.preset, 'mine', 'the map key wins over a body that names another preset');
});

test('a mode validator reports a configuration error, not a bare Error (M8)', () => {
    for (const raw of [{ nope: 1 }, { bash: 'yes' }, 'text']) {
        const error = message(() => resolveModeConfig(raw, 'ptc'));
        assert.ok(error instanceof ConfigError, 'raw ' + JSON.stringify(raw));
    }
});

test('a raw mode row still resolves, so the hoisted validation is not over-strict (M8)', () => {
    const merged = resolveMergedConfig({ ptc: { enabled: true, bashPath: 'C:/bash.exe', spillRetentionDays: 3 } });
    assert.doesNotThrow(() => resolveModeConfig(effectiveMode(merged.ptc, merged.global, false), 'ptc'));
});

test('a resolved slice cannot be validated, which is exactly why it is refused (M8/L19)', () => {
    const merged = resolveMergedConfig({});
    const error = message(() => resolveModeConfig(effectiveMode({ ...merged.ptc, raw: merged.ptc.config }, merged.global, false), 'ptc'));
    assert.ok(error instanceof ConfigError, 'the resolved body names keys a row never accepts');
});
test('an unvalidatable mode slice is rejected before anything mounts (M8)', async () => {
    const mounted = [];
    const root = {
        logger: { error: () => {} },
        plugin: (module, payload) => { mounted.push(typeof module === 'string' ? module : module?.name ?? 'anonymous'); },
        effect: () => {},
        on: () => {},
        get: () => undefined,
    };
    await apply(root, { ptc: { enabled: true, config: { nope: 1 } } });
    assert.deepEqual(mounted, ['dsh-ops/config-failure-notice'], 'only the notice mounts');
    const written = readFileSync(ledger, 'utf8');
    assert.match(written, /"layer":"config"/);
    assert.match(written, /"reason":"config-invalid"/);
});

// The PTC validator is reached from two places the entry point treats as configuration: a mode row
// through resolveModeConfig (lib/index.js:47) and the standalone `ptc` component row. Its own throws
// were plain Errors, so a mistyped allowedTools sailed past the `instanceof ConfigError` branch and
// took the whole row down instead of drawing the notice.
test('a malformed PTC body is a ConfigError, not a bare Error', () => {
    const cases = [
        ['not an object', 'text'],
        ['unknown key', { allowedTool: [] }],
        ['binaryPath type', { binaryPath: 7 }],
        ['required type', { required: 'yes' }],
        ['timeout ceiling', { toolCallTimeoutMs: 600001 }],
        ['non-array tools', { allowedTools: 'nope' }],
        ['unsupported api', { allowedTools: ['not-a-real-api'] }],
    ];
    for (const [label, raw] of cases) {
        const error = message(() => parsePtcConfig(raw));
        assert.ok(error instanceof ConfigError, label + ' must arrive as a ConfigError');
        assert.match(error.message, /^dsh-ops config: /u, label + ' keeps the shared prefix');
    }
});

test('a mode row with a malformed allowedTools is refused before anything mounts', () => {
    for (const allowedTools of ['nope', ['not-a-real-api'], { files_read: true }]) {
        const error = message(() => resolveModeConfig({ allowedTools }, 'ptc'));
        assert.ok(error instanceof ConfigError, 'allowedTools ' + JSON.stringify(allowedTools));
    }
});

test('a valid PTC body still resolves, so the check is not blanket', () => {
    const [api] = PTC_LOADABLE_TOOLS;
    assert.deepEqual(parsePtcConfig({ allowedTools: [api] }).allowedTools, [api]);
    assert.deepEqual(parsePtcConfig({}).allowedTools, PTC_LOADABLE_TOOLS);
});

test('the PTC validator keeps no bare Error behind', () => {
    const source = readFileSync(new URL('../../lib/ptc/config.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /throw new Error\(/u, 'every rejection must be a ConfigError');
    assert.ok(source.includes("import { ConfigError } from '../config-error.js'"), 'and be recognised by type');
});
