// billion-context folds old ranges of a session out of the model's view and records
// every fold in its own store: <BILI_SESSIONS_DIR>/index.db, table blocks, one row
// per folded range with (session_id, ord, start_seq, end_seq, active). That store is
// the only observable record of a fold on the DSH lane: the lane emits no
// compaction/* session events, and the host's own compaction is switched off by
// bili's compaction gate.
//
// Reading it is a read-only query on an indexed column (3ms measured on a 3.6GB
// store), so a per-step check is affordable. Two rules keep a broken store harmless:
//   - no store, no node:sqlite, a blocked lock, or any throw means "not folded":
//     the lesson stays latched, no bytes are spent, nobody sees a re-taught wall.
//   - ranges are cached per session for a minute: a fold that lands later is still
//     caught on the next refresh, and 551 steps do not become 551 queries.
//   - a store that is not there yet is re-probed, not remembered: bili creates index.db
//     with its first fold, so the probe that found no file must not be the last one.
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const STORE_ENV = 'BILI_SESSIONS_DIR';
const DB_FILE = 'index.db';
const CACHE_MS = 60000;
export const coversSeq = (ranges, seq) => Number.isInteger(seq) && ranges.some(range => seq >= range.startSeq && seq <= range.endSeq);
const cache = new Map();
let handle;
let opened = false;
const database = () => {
    if (opened)
        return handle;
    try {
        const dir = process.env[STORE_ENV];
        if (!dir)
            return undefined;
        const file = join(dir, DB_FILE);
        // A store that is not there yet is not a verdict: bili creates index.db with its first
        // fold, and a process that gave up here would answer "not folded" forever afterwards -
        // the lesson stays folded away and never comes back. Only a probe that cannot change
        // its answer (no driver, a store that would not open) is worth remembering.
        if (!existsSync(file))
            return undefined;
        handle = new (require('node:sqlite').DatabaseSync)(file, { readOnly: true });
    }
    catch (error) {
        handle = undefined;
    }
    opened = true;
    return handle;
};
/** Exposed for diagnostics and the retry test: forget the opened store and its cached ranges. */
export const forgetFoldStore = () => {
    try {
        handle?.close?.();
    }
    catch (error) {
        // A handle that cannot be closed still gets forgotten; the next probe opens the file again.
    }
    handle = undefined;
    opened = false;
    cache.clear();
};
export const activeRanges = (sessionId, now = Date.now()) => {
    if (typeof sessionId !== 'string' || sessionId.length === 0)
        return [];
    const cached = cache.get(sessionId);
    if (cached && now - cached.at < CACHE_MS)
        return cached.ranges;
    let ranges = [];
    try {
        ranges = database()
            ?.prepare('select start_seq as startSeq, end_seq as endSeq from blocks where session_id = ? and active = 1 order by start_seq')
            .all(sessionId) ?? [];
    }
    catch (error) {
        ranges = [];
    }
    cache.set(sessionId, { at: now, ranges });
    return ranges;
};
export const foldState = (sessionId, seq, now = Date.now()) => {
    const started = Date.now();
    const ranges = activeRanges(sessionId, now);
    return { folded: coversSeq(ranges, seq), ranges, queryMs: Date.now() - started };
};
export const lessonFoldedAway = (sessionId, seq, now = Date.now()) => foldState(sessionId, seq, now).folded;
