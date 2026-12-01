// M1: the pin table is the one operator-supplied input that reaches the filesystem, and its
// fields become path segments and an extraction directory. These assertions hold the line where
// node's own isAbsolute does not.
import { pinTable, validatePin } from '../../lib/cli/provision-shells.js';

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
console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exitCode = 1;
