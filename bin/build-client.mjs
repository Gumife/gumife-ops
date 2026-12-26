#!/usr/bin/env node
/**
 * Build the browser bundle (`lib/client.js`) from the client sources.
 *
 * The shipped bundle is a plain module registry: each source file is transpiled to
 * CommonJS by `tsc`, then wrapped as `{ imports, run(module, exports, require) }`.
 * The loader resolves a request through `imports` when the key is present and hands
 * everything else to the host `require` (React, the settings runtime).
 *
 * Upstream produced that file with a private packer, so this fork could not rebuild
 * it: the bundle stayed frozen at an older source state and the settings page kept
 * reading shapes the server no longer writes. This script reproduces the format
 * from the sources in this checkout instead.
 *
 * Usage:
 *   node bin/build-client.mjs            # write lib/client.js
 *   node bin/build-client.mjs --check    # fail when the checked-in bundle is stale
 *   node bin/build-client.mjs --root DIR # build another checkout
 *
 * `tsc` is not a dependency of this package: the script uses `$TSC` or the `tsc` on
 * PATH and fails loudly when neither is usable.
 * @module dsh-gumife-ops/bin/build-client
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The modules the bundle carries, in emission order (dependencies first). */
export const CLIENT_MODULES = Object.freeze([
    'settings/runtime-contract.js',
    'local/profile.js',
    'client/locales.js',
    'adapter/dsh/browser.js',
    'client/forms.js',
    'client/runtime.js',
    'client/row-schema.js',
    'client/row-form.js',
    'client/row-settings.js',
    'client/detail.js',
    'client/styles.js',
    'client/index.js',
]);

/** The bundle row id, and the module the loader returns. */
export const CLIENT_ENTRY = Object.freeze({ id: 'dsh-gumife-ops', module: 'client/index.js' });

const TSC_FLAGS = Object.freeze(['--allowJs', '--module', 'commonjs', '--target', 'es2022', '--skipLibCheck']);

/**
 * Transpile every bundle module to CommonJS.
 * @param options - `{ root, tsc, outDir }`.
 * @returns a map from module id to compiled source.
 */
export function compileModules({ root, tsc, outDir }) {
    const lib = join(root, 'lib');
    const sources = CLIENT_MODULES.map(id => join(lib, id.split('/').join('/')));
    const missing = sources.filter(file => !existsSync(file));
    if (missing.length > 0) throw new Error('missing client source: ' + missing.join(', '));
    const run = spawnSync(tsc, [...TSC_FLAGS, '--rootDir', lib, '--outDir', outDir, ...sources], {
        cwd: root,
        encoding: 'utf8',
        shell: process.platform === 'win32',
    });
    if (run.error) throw new Error('cannot run tsc (' + tsc + '): ' + run.error.message);
    if (run.status !== 0) throw new Error('tsc failed: ' + String(run.stderr || run.stdout || '').trim().slice(0, 800));
    const compiled = {};
    for (const id of CLIENT_MODULES) {
        const file = join(outDir, id.split('/').join('/'));
        if (!existsSync(file)) throw new Error('tsc produced no output for ' + id);
        compiled[id] = readFileSync(file, 'utf8');
    }
    return compiled;
}

/**
 * Map the relative `require` calls of one module onto bundle module ids.
 * @param id - the module being packed.
 * @param body - its compiled source.
 * @returns the `imports` table the loader consults.
 */
export function importsFor(id, body) {
    const known = new Set(CLIENT_MODULES);
    const table = {};
    for (const match of body.matchAll(/require\((['"])([^'"]+)\1\)/g)) {
        const specifier = match[2];
        if (!specifier.startsWith('.')) continue;
        const target = posix.normalize(posix.join(posix.dirname(id), specifier));
        if (known.has(target)) table[specifier] = target;
    }
    return table;
}

/**
 * Render the bundle text.
 * @param compiled - the map from module id to CommonJS source.
 * @returns the file contents.
 */
export function renderBundle(compiled) {
    const parts = [
        'window.__ModuleLoader__.load({id:"' + CLIENT_ENTRY.id + '",factory:(require)=>{\nconst modules={',
    ];
    CLIENT_MODULES.forEach((id, index) => {
        const body = compiled[id].replace(/\r\n/g, '\n').replace(/\s+$/, '');
        const imports = JSON.stringify(importsFor(id, body));
        const closing = index === CLIENT_MODULES.length - 1 ? '}}};' : '}},';
        parts.push((index === 0 ? '' : '\n') + '"' + id + '":{imports:' + imports + ',run(module,exports,require){\n' + body + closing);
    });
    parts.push(
        '\nconst cache=Object.create(null);',
        'function load(id){if(cache[id])return cache[id].exports;const entry=modules[id];if(!entry)throw new Error("Unknown OPS browser module: "+id);const module={exports:{}};cache[id]=module;entry.run(module,module.exports,request=>Object.hasOwn(entry.imports,request)?load(entry.imports[request]):require(request));return module.exports;}',
        'return load("' + CLIENT_ENTRY.module + '");',
        '}});',
        // A generated file that ends without a newline makes "how many lines" answer differently
        // to wc, to split('\n').length - 1 and to anything reading the last line, so the coverage
        // ledger disagreed with the checker about the same bundle on every rebuild.
        '\n',
    );
    const text = parts.join('');
    // A bundle that does not parse is worse than a stale one: the page goes blank and the
    // per-module checks below still pass. Compiling the text (never running it) costs nothing.
    try {
        new Function(text);
    } catch (error) {
        throw new Error('the rendered bundle does not parse: ' + (error instanceof Error ? error.message : String(error)));
    }
    return text;
}

/**
 * Build the bundle text for one checkout.
 * @param options - `{ root, tsc }`.
 * @returns the bundle text.
 */
export function buildClient({ root, tsc = process.env.TSC || 'tsc' }) {
    const outDir = mkdtempSync(join(tmpdir(), 'dsh-ops-client-'));
    try {
        return renderBundle(compileModules({ root, tsc, outDir }));
    } finally {
        rmSync(outDir, { recursive: true, force: true });
    }
}

function invokedDirectly() {
    return process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
}

function main(argv) {
    let root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    let check = false;
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];
        if (arg === '--check') { check = true; continue; }
        if (arg === '--root') {
            const value = argv[index + 1];
            if (value === undefined || value.startsWith('--')) {
                process.stderr.write('build-client: --root needs a directory\n');
                return 2;
            }
            root = resolve(value);
            index += 1;
            continue;
        }
        process.stderr.write('build-client: unknown argument ' + arg + '\n');
        return 2;
    }
    const target = join(root, 'lib', 'client.js');
    let built;
    try {
        built = buildClient({ root });
    } catch (error) {
        process.stderr.write('build-client: ' + (error instanceof Error ? error.message : String(error)) + '\n');
        return 2;
    }
    if (check) {
        const existing = existsSync(target) ? readFileSync(target, 'utf8') : '';
        if (existing === built) {
            process.stdout.write('Client bundle is up to date (' + CLIENT_MODULES.length + ' modules, ' + built.length + ' bytes)\n');
            return 0;
        }
        process.stderr.write('Client bundle is stale: lib/client.js differs from the sources (' + CLIENT_MODULES.length + ' modules). Run npm run build:client.\n');
        return 1;
    }
    writeFileSync(target, built);
    process.stdout.write('Wrote ' + target + ' (' + CLIENT_MODULES.length + ' modules, ' + built.length + ' bytes)\n');
    return 0;
}

if (invokedDirectly()) process.exitCode = main(process.argv.slice(2));