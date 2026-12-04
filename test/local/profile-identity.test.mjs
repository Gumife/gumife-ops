/**
 * The profile manager keys dependencies and bundles by package name.
 *
 * A literal naming the upstream package made `status` report "not installed"
 * while this plugin was running, and made `install` add a different package to
 * the profile. These checks pin the name to the fork own identity.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { profileCommand } from '../../lib/profile-install.js';
import { IDENTITY } from '../../lib/local/profile.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const source = fs.readFileSync(path.join(ROOT, 'lib', 'profile-install.js'), 'utf8');

/** Run one command, capturing what it printed. */
const capture = async (run) => {
    const lines = [];
    const original = console.log;
    console.log = (...args) => { lines.push(args.join(' ')); };
    try { return { code: await run(), text: lines.join('\n') }; }
    finally { console.log = original; }
};

/** A throwaway DSH home holding one profile manifest. */
const homeWith = (target, manifest) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-identity-'));
    const directory = path.join(home, 'profiles', target);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify(manifest, null, 2));
    return { home, directory };
};
const withHome = async (home, run) => {
    const previousHome = process.env.DSH_HOME;
    process.env.DSH_HOME = home;
    try { return await run(); }
    finally {
        if (previousHome === undefined) delete process.env.DSH_HOME;
        else process.env.DSH_HOME = previousHome;
    }
};
const status = async (target, manifest, directory = target) => {
    const { home } = homeWith(directory, manifest);
    try { return await withHome(home, () => capture(() => profileCommand('status', { profile: target }))); }
    finally { fs.rmSync(home, { recursive: true, force: true }); }
};

// --- identity -----------------------------------------------------------------
ok('1 the fork name equals the package name', IDENTITY.packageName === pkg.name, String(pkg.name));
ok('2 profile-install derives SELF from the identity', /const SELF = IDENTITY\.packageName;/u.test(source));

// --- status reads the row this fork occupies ----------------------------------
const installed = await status('desktop', {
    name: 'dsh-profile-desktop',
    dependencies: { [pkg.name]: 'link:E:/deepseek-workspace/dsh-ops-local' },
    dsh: { profile: { bundles: [pkg.name] } },
});
const installedReport = JSON.parse(installed.text);
ok('3 status sees the fork dependency row', installedReport.dependency === 'link:E:/deepseek-workspace/dsh-ops-local', installed.text);
ok('4 status sees the fork in bundles', installedReport.enabled === true, installed.text);
ok('5 status reports the resolved profile directory',
    installedReport.profile === 'desktop' && installedReport.directory.endsWith(path.join('profiles', 'desktop')));

// The defect: a profile holding only the upstream package read as "this one is not installed".
const upstream = await status('desktop', {
    name: 'dsh-profile-desktop',
    dependencies: { 'dsh-ops': '0.5.7' },
    dsh: { profile: { bundles: ['dsh-ops'] } },
});
const upstreamReport = JSON.parse(upstream.text);
ok('6 an upstream row is not this fork row',
    upstreamReport.dependency === null && upstreamReport.enabled === false, upstream.text);

const empty = await status('desktop', { name: 'dsh-profile-desktop' });
ok('7 a bare profile reports no dependency', JSON.parse(empty.text).dependency === null);
ok('8 a bare profile reports not enabled', JSON.parse(empty.text).enabled === false);

const tui = await status('tui', { name: 'dsh-profile-tui', dsh: { profile: { bundles: [pkg.name] } } }, 'dsh-tui');
ok('9 tui maps to dsh-tui', JSON.parse(tui.text).directory.endsWith(path.join('profiles', 'dsh-tui')));
ok('10 tui reports enabled', JSON.parse(tui.text).enabled === true);

// The refuse-to-guess guard is still in front of every operation.
{
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-empty-'));
    let threw = '';
    try { await withHome(home, () => capture(() => profileCommand('status', { profile: 'desktop' }))); }
    catch (error) { threw = String(error.message); }
    finally { fs.rmSync(home, { recursive: true, force: true }); }
    ok('11 an initialized profile is still required', threw.includes('Initialize the target DSH application/profile first'), threw);
}

// --- the command line names the same package ----------------------------------
/** A stand-in official CLI: preflight only stats it, and dry-run stops before spawning. */
const stubCli = () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-cli-'));
    const file = path.join(directory, process.platform === 'win32' ? 'dsh.cmd' : 'dsh');
    fs.writeFileSync(file, process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\n');
    return file;
};
const cli = stubCli();
const dryRun = async (operation) => {
    const { home } = homeWith('desktop', { name: 'dsh-profile-desktop' });
    try { return await withHome(home, () => capture(() => profileCommand(operation, { profile: 'desktop', dshCli: cli, dryRun: true }))); }
    finally { fs.rmSync(home, { recursive: true, force: true }); }
};

const install = await dryRun('install');
ok('12 install asks for this package and version', install.text.includes(pkg.name + '@' + pkg.version), install.text);
ok('13 install does not ask for the upstream package', !install.text.includes('dsh-ops@' + pkg.version), install.text);

const remove = await dryRun('uninstall');
ok('14 uninstall removes this package', /remove dsh-ops-local(\s|$)/u.test(remove.text), remove.text);
ok('15 uninstall does not remove the upstream package', !/remove dsh-ops(\s|$)/u.test(remove.text), remove.text);

{
    const { home } = homeWith('desktop', { name: 'dsh-profile-desktop' });
    const previousSpec = process.env.DSH_OPS_INSTALL_SPEC;
    process.env.DSH_OPS_INSTALL_SPEC = 'dsh-ops-local@9.9.9-probe';
    let override;
    try { override = await withHome(home, () => capture(() => profileCommand('install', { profile: 'desktop', dshCli: cli, dryRun: true }))); }
    finally {
        if (previousSpec === undefined) delete process.env.DSH_OPS_INSTALL_SPEC;
        else process.env.DSH_OPS_INSTALL_SPEC = previousSpec;
        fs.rmSync(home, { recursive: true, force: true });
    }
    ok('16 the install-spec override still wins', override.text.includes('dsh-ops-local@9.9.9-probe'), override.text);
}

// --- source gates -------------------------------------------------------------
ok('17 no dependency literal names the upstream package', !/dependencies\?\.\['dsh-ops'\]/u.test(source));
ok('18 no bundle check names the upstream package', !/bundles\.includes\('dsh-ops'\)/u.test(source));
ok('19 no removal argument names the upstream package', !/operation === 'install' \?[^\n]*: 'dsh-ops'\];/u.test(source));
ok('20 every argument goes through SELF', /dependency: dependencies\?\.\[SELF\]/u.test(source)
    && /bundles\.includes\(SELF\)/u.test(source)
    && /`\$\{SELF\}@\$\{version\}`/u.test(source));

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }
