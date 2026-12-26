// The 0.5.7 payload decides what a search may observe by name, not by prefix,
// so operator files that merely start with a sidecar's name stay visible. This
// file guards both halves: the ported sources still say so, and the staged
// binary still behaves that way when a request asks for hidden paths.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { WORKER_OUTPUT_BYTES } from '../../lib/execution/protocol.js';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const NATIVE = path.join(ROOT, 'native');
const read = rel => readFileSync(path.join(NATIVE, rel), 'utf8');

const WORKER = path.join(ROOT, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');

// Fixtures live outside the repository: the suite must not leave untracked paths.
const SANDBOX = path.resolve(ROOT, '..', '.scratch', 'native-search-exclusions');
const TEMPORARY = '.notes.txt.dsh-ops-11111111-1111-4111-8111-111111111111';
// Requests are written beside the fixture, never inside it: a grep for a word the
// envelope itself contains would otherwise find its own request file.
const IO = path.resolve(ROOT, '..', '.scratch', 'native-search-exclusions-io');

function buildFixture() {
    rmSync(SANDBOX, { recursive: true, force: true });
    mkdirSync(path.join(SANDBOX, '.github', 'workflows'), { recursive: true });
    mkdirSync(path.join(SANDBOX, '.dsh-ops'), { recursive: true });
    writeFileSync(path.join(SANDBOX, 'plain.txt'), 'hello world\n');
    writeFileSync(path.join(SANDBOX, '.dsh-ops.json'), '{"operator":true}\n');
    writeFileSync(path.join(SANDBOX, '.github', 'workflows', 'ci.yml'), 'name: ci\n');
    writeFileSync(path.join(SANDBOX, '.dsh-ops', 'state.json'), '{"plugin":true}\n');
    writeFileSync(path.join(SANDBOX, TEMPORARY), 'uncommitted bytes\n');
}

/**
 * Run one request through the packaged worker.
 *
 * The process is started through `bash` with file redirection and ignored
 * stdio on purpose: inside the DSH sandbox a child that pipes another
 * program's stdio cannot open a named pipe (EPERM), while a shell redirection
 * is ordinary file I/O and works.
 */
function call(tool, args) {
    mkdirSync(IO, { recursive: true });
    const request = path.join(IO, `request-${tool}-${args.includeHidden === true ? 'on' : 'off'}.json`);
    const answer = `${request}.answer`;
    const envelope = {
        version: 1,
        requestId: `probe-${tool}-${args.includeHidden === true ? 'on' : 'off'}`,
        component: 'file',
        budget: { timeoutMs: 30000, maxBytes: WORKER_OUTPUT_BYTES },
        request: { root: SANDBOX, scope: 'native-search-exclusions', tool, args, read_only: true, deny_roots: [], deny_credential_names: true },
    };
    writeFileSync(request, JSON.stringify(envelope));
    rmSync(answer, { force: true });
    const command = `"${WORKER}" < "${request}" > "${answer}"`;
    const spawned = spawnSync('bash', ['-c', command], { stdio: 'ignore' });
    assert.equal(spawned.status, 0, `the worker exited ${spawned.status} for ${tool}`);
    assert.ok(existsSync(answer), 'the worker wrote no answer');
    const parsed = JSON.parse(readFileSync(answer, 'utf8'));
    assert.notEqual(parsed.status, 'error', JSON.stringify(parsed.error ?? parsed).slice(0, 300));
    return parsed;
}

const relative = (items) => items.map(entry => path.relative(SANDBOX, entry).split(path.sep).join('/')).sort();

const behavioural = process.platform === 'win32' && existsSync(WORKER);

test('a caller file that merely starts with the sidecar name is content', () => {
    const source = read('crates/ops-search/src/exclusions.rs');
    assert.match(source, /pub\(crate\) fn internal\(name: &str\) -> bool/);
    assert.match(source, /name\.eq_ignore_ascii_case\("\.dsh-ops"\)/);
    assert.match(source, /fn update_lock\(name: &str\)/);
    assert.match(source, /fn atomic_temporary\(name: &str\)/);
    assert.match(source, /fn v4_uuid\(value: &str\)/);
    // The whole-shape test, spelled out: a prefix rule is what took an operator's
    // .notes.txt.dsh-ops-personal-backup with it once already.
    assert.match(source, /digest\.len\(\) == 64 && digest\.bytes\(\)\.all\(\|byte\| byte\.is_ascii_hexdigit\(\)\)/);
});

test('the scan carries an opt-in instead of a second code path', () => {
    const scan = read('crates/ops-search/src/scan.rs');
    assert.match(scan, /pub include_hidden: bool/);
    assert.match(scan, /include_hidden: false/);
    assert.match(scan, /if \(dotdir\(&child, root\) && !self\.include_hidden\) \|\| internal\(&name\) \|\| reserved\(&name\)/);
    const search = read('crates/ops-search/src/search.rs');
    assert.match(search, /scan\.include_hidden \|\| request\.cache_dir\.is_none\(\)/);
});

test('the other four upstream repairs are in the sources', () => {
    assert.match(read('crates/ops-documents/src/pdf_container.rs'), /Resolve one stream Length \(#788\)/);
    assert.match(read('crates/ops-files/src/file_path.rs'), /fn asar_archive\(name: &str\) -> bool/);
    assert.match(read('crates/ops-files/src/rendered_text.rs'), /pub fn decode_rendered\(text: &str\) -> String/);
    const ea = read('windows-metadata/src/ea.rs');
    assert.match(ea, /pub fn capture\(file: &File\) -> io::Result<CapturedEas>/);
    assert.match(ea, /pub fn restore\(file: &File, captured: &CapturedEas\) -> io::Result<\(\)>/);
    assert.match(read('src/main.rs'), /"discover_tool"/);
});

test('the staged payload describes the binary beside it, and names its upstream when prebuilt', () => {
    for (const target of ['win32-x64']) {
        const dir = path.join(ROOT, 'runtime', target);
        const name = target === 'win32-x64' ? 'dsh-ops-worker.exe' : 'dsh-ops-worker';
        const receipt = JSON.parse(readFileSync(path.join(dir, 'provenance.json'), 'utf8'));
        assert.equal(receipt.target, target);
        assert.equal(receipt.executable, name);
        // A payload built from this tree has no upstream release behind it, and that is the shape
        // a CI build produces. Only the prebuilt shape has to name one.
        if (receipt.upstream_version !== undefined)
            assert.equal(receipt.upstream_version, '0.5.7', `${target} names upstream ${receipt.upstream_version}`);
        const digest = createHash('sha256').update(readFileSync(path.join(dir, name))).digest('hex');
        assert.equal(receipt.sha256, digest, `${target} receipt does not describe the binary beside it`);
        assert.ok(statSync(path.join(dir, name)).size > 1_000_000);
    }
});

test('a hidden-path opt-in exposes caller dotfiles, not plugin sidecars', { skip: behavioural ? false : 'needs the packaged win32 worker' }, () => {
    buildFixture();
    const off = call('glob', { path: SANDBOX, pattern: ['**/*'], limit: 50, includeHidden: false });
    assert.deepEqual(relative(off.items), ['plain.txt'], 'dot content is not default content');
    const on = call('glob', { path: SANDBOX, pattern: ['**/*'], limit: 50, includeHidden: true });
    assert.deepEqual(relative(on.items), ['.dsh-ops.json', '.github/workflows/ci.yml', 'plain.txt'], 'the opt-in misses caller dotfiles or leaks a sidecar');
    assert.equal(on.skipReasons.excluded, 2, 'the sidecar directory and the atomic temporary are the only exclusions left');
});

test('an uncommitted atomic temporary is unreachable even with the opt-in', { skip: behavioural ? false : 'needs the packaged win32 worker' }, () => {
    const answer = call('grep', { path: SANDBOX, pattern: 'uncommitted', includeHidden: true });
    assert.deepEqual(answer.items, [], 'the temporary staged for rename was searchable');
    assert.equal(answer.matched, 0);
    assert.ok(answer.scannedFiles >= 3, 'the opt-in stopped scanning ordinary files');
});
