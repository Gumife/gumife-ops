/**
 * A temp directory this sandbox refuses to write turns every mkdtemp into EPERM,
 * which then reads as a plugin defect rather than as an environment that said no.
 * Probe once, and fall back to a directory this checkout owns.
 *
 * Shared rather than copied: the suite and the release script both needed the same
 * answer, and a second copy is how the two entry points start disagreeing.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const FALLBACK = fileURLToPath(new URL('../native/target/tmp/', import.meta.url))

/**
 * The directory scratch work should be created in.
 * Exports TEMP and TMP for child processes when the system temp is refused, because
 * a child that inherits an unwritable one fails with the same misleading EPERM.
 * @returns {string} an absolute path that accepts mkdtemp.
 */
export function workRoot() {
    let root
    try {
        const probe = mkdtempSync(path.join(tmpdir(), 'dsh-ops-temp-probe-'))
        rmSync(probe, { recursive: true, force: true })
        // The resolved spelling, not the configured one. A Windows runner keeps its temp under
        // `RUNNER~1`, so every path created below it differs from its own resolved form while
        // nothing is redirected; the suites compare those two spellings and a machine without
        // 8.3 names never shows it. Handing out the long spelling removes the difference where
        // it is made instead of teaching every call site about it.
        root = realpathSync.native(tmpdir())
    }
    catch {
        mkdirSync(FALLBACK, { recursive: true })
        root = FALLBACK
        console.error('temp: system temp is not writable; using ' + FALLBACK)
    }
    process.env.TEMP = root
    process.env.TMP = root
    return root
}
