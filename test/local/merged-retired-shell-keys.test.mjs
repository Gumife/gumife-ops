import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { resolveMergedConfig } from '../../lib/settings/merged.js';
import { resolveModeConfig } from '../../lib/presets/config.js';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..', '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const sectionAfter = (text, heading) => {
    const start = text.indexOf(heading);
    assert.notEqual(start, -1, `missing heading ${heading}`);
    const rest = text.slice(start + heading.length);
    const end = rest.indexOf('\n---');
    return end === -1 ? rest : rest.slice(0, end);
};

const OLD_EN = '`shellPolicy: deny-host-shell` refuses the host shells in';
const OLD_ZH = '会拒绝 `deniedHostTools` 列表中的宿主 shell';

test('the single row rejects shellPolicy as an unknown section', () => {
    assert.throws(() => resolveMergedConfig({ shellPolicy: 'deny-host-shell' }), (error) => {
        assert.match(error.message, /unknown section "shellPolicy"/u);
        assert.match(error.message, /accepted sections are global, minimal, standard, ptc, cordis/u);
        return true;
    });
});

test('the single row rejects deniedHostTools the same way', () => {
    assert.throws(() => resolveMergedConfig({ deniedHostTools: ['pwsh'] }), /unknown section "deniedHostTools"/u);
});

test('no mode row accepts them either, so nothing can consume them', () => {
    assert.throws(() => resolveModeConfig({ shellPolicy: 'advise' }, 'standard'), /unknown key\(s\) "shellPolicy"/u);
    assert.throws(() => resolveModeConfig({ deniedHostTools: ['pwsh'] }, 'standard'), /unknown key\(s\) "deniedHostTools"/u);
});

test('host PowerShell is handled by each preset hidePwsh instead', () => {
    const out = resolveMergedConfig({});
    assert.equal(out.global.hidePwsh, true);
    assert.equal(out.standard.config.hidePwsh, true);
    assert.equal(out.standard.config.bash, true);
    assert.equal(resolveMergedConfig({ standard: { hidePwsh: false } }).standard.config.hidePwsh, false);
    assert.equal(resolveMergedConfig({ global: { hidePwsh: false } }).global.hidePwsh, false);
});

test('the refused-shell code lives only in the retired row module', () => {
    const legacy = read('lib/legacy/host.js');
    assert.match(legacy, /function installHostShellDenial\(ctx, config\)/u);
    const shell = read('lib/components/shell/index.js');
    assert.match(shell, /if \(retiredLegacyRow\(ctx, 'shell'\)\)\s*\n\s*return;/u);
    assert.match(shell, /applyComponent\(ctx, config, 'shell'\)/u);
});

test('the merged row mounts no shell component at all', () => {
    const merged = read('lib/settings/merged.js');
    const features = /export const FEATURES = \[([^\]]+)\]/u.exec(merged);
    assert.ok(features, 'FEATURES is declared');
    assert.doesNotMatch(features[1], /'shell'/u);
    const index = read('lib/index.js');
    assert.doesNotMatch(index, /components\/shell/u);
});

test('hostShellEnforcement is defined and never called', () => {
    const policy = read('lib/policy.js');
    assert.match(policy, /export function hostShellEnforcement\(/u);
    const callers = read('lib/legacy/host.js') + read('lib/components/shell/index.js') + read('lib/index.js');
    assert.doesNotMatch(callers, /hostShellEnforcement\(/u);
});

test('the troubleshooting entry says the policy belongs to the retired layout', () => {
    const en = sectionAfter(read('docs/troubleshooting.md'), '### Host shells are being refused');
    assert.match(en, /retired multi-row layout/u);
    assert.match(en, /unknown section "shellPolicy"/u);
    assert.match(en, /publishes no ops tool at all/u);
    assert.match(en, /hidePwsh/u);
    assert.doesNotMatch(en, /refuses the host shells in `deniedHostTools`/u);
});

test('the Chinese entry says the same thing', () => {
    const zh = sectionAfter(read('docs/常见问题.md'), '### 宿主 shell 被拒绝');
    assert.match(zh, /已退役的多行布局/u);
    assert.match(zh, /会被当作未知段拒绝/u);
    assert.match(zh, /不发布任何 ops 工具/u);
    assert.match(zh, /hidePwsh/u);
    assert.doesNotMatch(zh, /会拒绝 `deniedHostTools` 列表中的宿主 shell/u);
});

test('both reference pages state the rejection instead of implying support', () => {
    const en = read('docs/configuration-reference.md');
    assert.match(en, /rejected\s+as an unknown section and the whole row publishes no ops tool/u);
    const zh = read('docs/配置参考.md');
    assert.match(zh, /会被当作未知段拒绝，整行不会发布任何 ops 工具/u);
});

test('the matchers are not vacuous: the old promises are what they reject', () => {
    assert.match(OLD_EN, /refuses the host shells in/u);
    assert.match(OLD_ZH, /会拒绝 `deniedHostTools` 列表中的宿主 shell/u);
    assert.doesNotMatch(read('docs/troubleshooting.md'), new RegExp(OLD_EN.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'));
    assert.doesNotMatch(read('docs/常见问题.md'), new RegExp(OLD_ZH.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'));
});