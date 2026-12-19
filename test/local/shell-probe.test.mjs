// The shell preflight exists so the failure names the missing shell, not the worker downstream.
import assert from 'node:assert/strict';
import test from 'node:test';
import { describeProbe, probeBash } from '../../scripts/shell-probe.mjs';

test('the shell these suites use is runnable here', () => {
    const probe = probeBash();
    assert.equal(probe.ok, true, describeProbe(probe));
});

test('a missing shell is reported with the way out, not with the worker failure', () => {
    const probe = probeBash({ exec: 'dsh-ops-no-such-shell-xyz' });
    assert.equal(probe.ok, false);
    const line = describeProbe(probe, 'win32');
    assert.match(line, /dsh-ops-no-such-shell-xyz/u, 'the line names the executable');
    assert.match(line, /Git for Windows/u, 'the line says what to install');
    assert.doesNotMatch(line, /worker exited/u, 'the line does not blame the worker');
});

test('the hint follows the platform', () => {
    const probe = probeBash({ exec: 'dsh-ops-no-such-shell-xyz' });
    assert.match(describeProbe(probe, 'linux'), /POSIX shell/u);
});