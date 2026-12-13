/**
 * Which suites to run, and which of them still exist.
 *
 * test/local is a live directory. The runner used to read it once and hand that list to
 * `node --test`; when a path disappeared between the two steps (a leftover file removed by its
 * owner, a tree restored mid-run) node reported the missing module and the run looked like a test
 * FAILURE. A missing file is not a test result, and listing is cheap — so both facts are made
 * explicit here, and testable without having to lose a race on purpose.
 */
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** True when `full` is a regular file right now. A directory ending in .test.mjs is not a suite. */
export function isSuiteFile(full, stat = statSync) {
    try {
        return stat(full).isFile();
    }
    catch {
        return false;
    }
}

/** Every *.test.mjs under `dir` that is a real file at the moment of the call, sorted. */
export function listSuites(dir, stat = statSync) {
    let names;
    try {
        names = readdirSync(dir);
    }
    catch {
        return [];
    }
    return names
        .filter((name) => name.endsWith(".test.mjs"))
        .sort()
        .map((name) => join(dir, name))
        .filter((full) => isSuiteFile(full, stat));
}

/** The subset of `files` that still exists, in the original order. */
export function stillPresent(files, present = (full) => isSuiteFile(full)) {
    return files.filter((full) => present(full));
}
