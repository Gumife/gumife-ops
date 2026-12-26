/**
 * A temp directory this sandbox refuses to write turns every mkdtemp into EPERM,
 * which then reads as a plugin defect rather than as an environment that said no.
 * Probe once, and fall back to a directory this checkout owns.
 *
 * Shared rather than copied: the suite and the release script both needed the same
 * answer, and a second copy is how the two entry points start disagreeing.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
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
    try {
        const probe = mkdtempSync(path.join(tmpdir(), 'dsh-ops-temp-probe-'))
        rmSync(probe, { recursive: true, force: true })
        return tmpdir()
    }
    catch {
        mkdirSync(FALLBACK, { recursive: true })
        process.env.TEMP = FALLBACK
        process.env.TMP = FALLBACK
        console.error('temp: system temp is not writable; using ' + FALLBACK)
        return FALLBACK
    }
}
