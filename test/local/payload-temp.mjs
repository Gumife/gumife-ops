/** A temporary location the bundled payload can actually write.
 *
 * The test process runs at the user's integrity level and the shipped executables do not: they live
 * inside the repository tree and inherit its mandatory label, and Windows starts a process at the
 * lower of the token's level and the image file's. A directory this test process can write is
 * therefore no evidence that `dsh-ops-worker.exe` or `niubash/niu.exe` can, and three suites failed
 * on exactly that difference (`ACCESS_DENIED`, os error 5) with no product behaviour involved.
 *
 * Each caller passes the payload it cares about as a probe, so "writable" is decided by the
 * executable that has to write, never by this module guessing. The repository-local fallback lives
 * under `native/target`, which the repository's .gitignore already covers.
 *
 * @module test/local/payload-temp
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path, { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const chosen = new Map();

/**
 * A base directory the payload can write, verified by the caller's own probe.
 * @param probe - returns true when the payload managed to write inside the given directory.
 * @param label - short name for the located directory and for the failure message.
 * @returns absolute path of a writable base directory.
 */
export function payloadTempBase(probe, label) {
    const cached = chosen.get(label);
    if (cached !== undefined && existsSync(cached))
        return cached;
    const candidates = [path.join(os.tmpdir(), 'dsh-ops-tests-' + label), path.join(ROOT, 'native', 'target', 'test-tmp', label)];
    const refused = [];
    for (const candidate of candidates) {
        mkdirSync(candidate, { recursive: true });
        const scratch = mkdtempSync(path.join(candidate, 'probe-'));
        let writable = false;
        try {
            writable = probe(scratch) === true;
        }
        finally {
            rmSync(scratch, { recursive: true, force: true });
        }
        if (writable) {
            chosen.set(label, candidate);
            return candidate;
        }
        refused.push(candidate);
    }
    throw new Error('no temporary directory the payload can write for "' + label + '": it refused ' + refused.join(' and ')
        + '. This test process can write to the system temp root and the payload cannot, which is the integrity label of the tree the payload ships in, not a product failure.');
}
