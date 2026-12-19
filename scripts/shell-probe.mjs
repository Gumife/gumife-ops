/** Preflight for the suites that drive the packaged worker through `bash`. */
import { spawnSync } from 'node:child_process';

/** Where Windows installs the MSYS bash those suites expect. */
export const GIT_BASH_DIRS = ['C:/Program Files/Git/usr/bin', 'C:/Program Files/Git/bin'];

/**
 * Is a shell runnable? Twenty-five suites shell out to `bash` to pipe a request into the worker, and
 * without it every one of them fails as `the worker exited null` - a message that names the worker
 * and hides the real cause (spawn ENOENT). Measured 2026-12-18 on Windows: `where.exe bash` was empty
 * in a plain PowerShell and 25 of 1205 tests failed for that reason alone.
 */
export function probeBash({ exec = 'bash', spawn = spawnSync } = {}) {
    const result = spawn(exec, ['-c', 'exit 0'], { stdio: 'ignore' });
    const ok = result?.status === 0 && !result?.error;
    return { ok, exec, reason: ok ? '' : (result?.error?.code ?? 'exit ' + String(result?.status)) };
}

/** One line that says what to install or how to widen PATH, not what failed downstream. */
export function describeProbe(probe, platform = process.platform) {
    if (probe.ok) return '';
    const hint = platform === 'win32'
        ? 'install Git for Windows, or put ' + GIT_BASH_DIRS.join(' and ') + ' at the front of PATH'
        : 'install a POSIX shell (bash) and put it on PATH';
    return 'test-local: `' + probe.exec + '` is not runnable (' + probe.reason + '); 25 suites shell out to it. ' + hint + '.';
}