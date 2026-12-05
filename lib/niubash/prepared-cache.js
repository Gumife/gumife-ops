/** Version-level prepared runtime cleanup, never command-lifetime cleanup. */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const PREPARED_NAME = /^[a-f0-9]{64}(?:\.(?:broken|stage|retired)-[A-Za-z0-9-]+)*$/u;
/** Only our exact version namespace and real directories are cleanup candidates. */
export function preparedNiubashEntries(current) {
    const parent = path.dirname(current);
    try {
        const root = fs.lstatSync(parent);
        if (!root.isDirectory() || root.isSymbolicLink())
            return [];
        return fs.readdirSync(parent, { withFileTypes: true })
            .filter(entry => entry.name !== path.basename(current) && PREPARED_NAME.test(entry.name)
            && entry.isDirectory() && !entry.isSymbolicLink())
            .map(entry => path.join(parent, entry.name));
    }
    catch {
        return [];
    }
}
/** Rename a live name once before deletion: a Windows image/sharing lock refuses it and leaves the
 * sibling for the next host start. A `.retired-` name is already out of use and is removed in place:
 * renaming it again while another process deletes it splits one tree across two names, and
 * `rmSync` with `force` reports success for the half it no longer finds.
 */
export function retirePreparedNiubash(directory) {
    const name = path.basename(directory);
    if (!PREPARED_NAME.test(name))
        return false;
    let retired = directory;
    try {
        const info = fs.lstatSync(directory);
        if (!info.isDirectory() || info.isSymbolicLink())
            return false;
        if (!/\.retired-[A-Za-z0-9-]+$/u.test(name)) {
            retired = `${directory}.retired-${randomUUID()}`;
            fs.renameSync(directory, retired);
        }
    }
    catch {
        return false;
    }
    try {
        fs.rmSync(retired, { recursive: true, force: true });
        return true;
    }
    catch {
        return false;
    }
}
/**
 * One prepared payload is kept per host, not per pin.
 *
 * A prepared runtime is a ~400 MB copy of the pinned tree, so the first successful preparation in a
 * process retires every other one under the same parent — including another pin's complete version,
 * which a later switch to that pin has to rebuild. That trade is deliberate (idle copies of a shell
 * nobody selected cost disk on every host), but it used to be invisible: the directories simply
 * disappeared. The retired names are returned so the caller can say so, and `dsh-ops cache reclaim`
 * lists whatever is left for anyone who keeps several pins on purpose.
 *
 * A sibling still building another pin (`.stage-` on a different hash) is not idle garbage and is
 * skipped: two hosts preparing different pins must not eat each other's half-written trees.
 *
 * @param current - the prepared root that just succeeded.
 * @returns the names this call actually retired.
 */
export function reclaimPreparedNiubash(current) {
    const hash = path.basename(current);
    const retired = [];
    for (const directory of preparedNiubashEntries(current)) {
        const name = path.basename(directory);
        // Another pin may still be building; only our own hash's staging losers are online garbage.
        if (name.slice(0, 64) !== hash && name.slice(64).startsWith('.stage-'))
            continue;
        if (retirePreparedNiubash(directory))
            retired.push(name);
    }
    return retired;
}
