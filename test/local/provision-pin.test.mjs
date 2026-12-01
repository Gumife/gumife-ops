// M1: the pin table is the one operator-supplied input that reaches the filesystem, and its
// fields become path segments and an extraction directory. These assertions hold the line where
// node's own isAbsolute does not.
import { curlArgs, pinTable, validatePin } from '../../lib/cli/provision-shells.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail) => {
    if (condition) { passed += 1; console.log('ok   ' + name); }
    else { failures.push(name); console.log('FAIL ' + name + (detail === undefined ? '' : ': ' + detail)); }
};
const rejects = (patch, field) => {
    const pin = { ...base, ...patch };
    try {
        validatePin(pin, 0);
        return 'accepted';
    }
    catch (error) {
        return String(error.message).includes(field) ? true : 'wrong message: ' + error.message;
    }
};

const base = pinTable()[0];
ok('M1 the shipped pin table still validates', base !== undefined && typeof base.version === 'string', JSON.stringify(base?.version));

for (const value of ['.', '..', './1.0', '1.0/../x', '1.0\\..\\x', 'C:1.0'])
    ok('M1 version ' + JSON.stringify(value) + ' is not a plain name', rejects({ version: value }, '.version') === true,
        String(rejects({ version: value }, '.version')));
for (const value of ['C:Windows', 'C:\\Windows', 'C:/Windows', '/etc', '../up', 'bin/../../x'])
    ok('M1 extractTo ' + JSON.stringify(value) + ' stays inside the version directory',
        rejects({ extractTo: value }, '.extractTo') === true, String(rejects({ extractTo: value }, '.extractTo')));
for (const value of ['.', 'bin', 'sub/dir'])
    ok('M1 extractTo ' + JSON.stringify(value) + ' is still accepted', rejects({ extractTo: value }, '.extractTo') === 'accepted',
        String(rejects({ extractTo: value }, '.extractTo')));
ok('M1 the shipped default extraction directories are unaffected',
    pinTable().every(pin => pin.extractTo === '.' || pin.extractTo === 'bin'),
    JSON.stringify(pinTable().map(pin => pin.extractTo)));

// M2: the url becomes curl's argv tail, so it must be an address curl cannot read as an option.
for (const value of ['-K/home/me/curlrc', '--config=/tmp/x', 'file:///etc/passwd', 'ftp://host/x.tgz', 'not a url', 'https:relative'])
    ok('M2 url ' + JSON.stringify(value) + ' is not accepted', rejects({ url: value }, '.url') === true,
        String(rejects({ url: value }, '.url')));
for (const value of ['https://example.invalid/pwsh-7.4.6-linux-x64.tar.gz', 'http://127.0.0.1:8080/pin.tgz'])
    ok('M2 url ' + JSON.stringify(value) + ' is accepted', rejects({ url: value }, '.url') === 'accepted',
        String(rejects({ url: value }, '.url')));
ok('M2 the shipped pin table urls are all http(s)',
    pinTable().every(pin => /^https?:\/\//u.test(pin.url)),
    JSON.stringify(pinTable().map(pin => pin.url.slice(0, 24))));

const argv = curlArgs({ pin: { url: 'https://example.invalid/a.tgz', assetFile: 'a.tgz' }, file: 'out.tgz' });
ok('M2 the url sits after a bare --', argv[argv.length - 2] === '--' && argv[argv.length - 1] === 'https://example.invalid/a.tgz',
    JSON.stringify(argv.slice(-3)));
const proxied = curlArgs({ pin: { url: 'https://example.invalid/a.tgz', assetFile: 'a.tgz' }, file: 'out.tgz', proxy: 'http://p:3128' });
ok('M2 the proxy stays a real option and the url stays last',
    proxied.includes('--proxy') && proxied[proxied.indexOf('--proxy') + 1] === 'http://p:3128'
        && proxied[proxied.length - 2] === '--', JSON.stringify(proxied.slice(-4)));

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exitCode = 1;
