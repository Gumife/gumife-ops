import { CONTINUATION_TOOLS as readers } from '../../capabilities/registry.js';
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
const integer = (value) => Number.isSafeInteger(value) && Number(value) >= 0;
const PREFIX = 'ops-next-v1:';
/** Lines a caller gets when it named no limit; mirrors the worker's own default page. */
const CONTINUE_LIMIT = 200;
/** The most one continuation may ask for: ~40 000 characters, inside the 128 KiB output budget. */
const CONTINUE_LIMIT_CAP = 1000;
function encode(tool, args) {
    try {
        const token = PREFIX + JSON.stringify({ version: 1, tool, args });
        return Buffer.byteLength(token) <= 8192 ? token : undefined;
    }
    catch {
        return undefined;
    }
}
/** Decode only; callers choose whether and when to invoke an available SDK binding. */
export function decodeContinuation(token) {
    if (typeof token !== 'string' || Buffer.byteLength(token) > 8192 || !token.startsWith(PREFIX))
        return undefined;
    try {
        const value = object(JSON.parse(token.slice(PREFIX.length)));
        const args = object(value?.args);
        if (!value || value.version !== 1 || !readers.includes(value.tool) || !args)
            return undefined;
        if (value.tool === 'result' && args.action !== 'page')
            return undefined;
        return { version: 1, tool: value.tool, args };
    }
    catch {
        return undefined;
    }
}
function readMany(args, data) {
    if (!Array.isArray(args.files) || !Array.isArray(data.items) || !integer(data.nextIndex)
        || data.nextIndex === 0 || data.nextIndex !== data.items.length)
        return undefined;
    const files = [];
    for (const [index, raw] of data.items.entries()) {
        const item = object(raw), request = object(args.files[index]);
        if (!item || !request || item.error)
            return undefined;
        if (item.complete === false) {
            if (!integer(item.nextOffset) || item.nextOffset <= Number(request.offset ?? 1))
                return undefined;
            files.push({ ...request, offset: item.nextOffset });
        }
    }
    files.push(...args.files.slice(data.nextIndex));
    return files.length ? { files } : undefined;
}
export function continuationFor(tool, rawArgs, data) {
    const args = object(rawArgs) ?? {};
    // A page carries its original reference too; advance that page before considering a new spill.
    if (tool === 'result') {
        return args.action === 'page' && integer(data.nextOffset) && data.nextOffset > Number(args.offset ?? 0)
            ? encode('result', { ...args, offset: data.nextOffset }) : undefined;
    }
    const reference = object(data.reference);
    if (typeof reference?.refId === 'string' && reference.refId.startsWith('ref://')) {
        return encode('result', { action: 'page', id: reference.refId, offset: 0,
            ...(typeof data.referenceRoot === 'string' ? { root: data.referenceRoot } : {}) });
    }
    if ((tool === 'grep' || tool === 'glob') && data.scanComplete === true && typeof data.continuation === 'string') {
        return encode(tool, { ...args, continuation: data.continuation, ...(integer(data.nextOffset) ? { offset: data.nextOffset } : {}) });
    }
    if (tool === 'read_table' || tool === 'read_docx' || tool === 'read_pdf') {
        const offset = args.offset ?? 1;
        return data.scanComplete === true && typeof data.revision === 'string' && /^[a-f0-9]{64}$/u.test(data.revision)
            && integer(offset) && offset > 0 && integer(data.nextOffset) && data.nextOffset > offset
            && integer(data.total) && data.nextOffset <= data.total
            ? encode(tool, { ...args, offset: data.nextOffset }) : undefined;
    }
    if (tool === 'read_files') {
        const next = readMany(args, data);
        return next ? encode('read_files', next) : undefined;
    }
    if ((tool === 'inspect_local_file' || tool === 'diff') && integer(data.nextOffset)
        && data.nextOffset > Number(args.offset ?? (tool === 'inspect_local_file' ? 1 : 0))) {
        // The worker folds an offset of 0 onto the first line but reports the cursor as
        // offset + limit, so resuming there replays the first page. Offset 0 and offset 1
        // ask for the same page, so the next page starts after a full page of lines.
        const cursor = tool === 'inspect_local_file' && Number(args.offset) === 0 && integer(args.limit)
            ? Math.max(Number(args.limit) + 1, data.nextOffset)
            : data.nextOffset;
        // A continuation the model is told to make should finish the file when it can. The page
        // already carries lineCount, so asking for the same 200 lines again spends a round trip
        // per side of it: a 500-line file took three calls where two suffice. Widen to what is
        // left, capped so one page cannot swallow the whole output budget, and never below what
        // the caller asked for — an explicit large limit stays large.
        const given = integer(args.limit) ? Number(args.limit) : CONTINUE_LIMIT;
        const remaining = tool === 'inspect_local_file' && integer(data.lineCount) && Number(data.lineCount) >= cursor
            ? Number(data.lineCount) - cursor + 1
            : undefined;
        const limit = remaining === undefined ? given : Math.max(given, Math.min(remaining, CONTINUE_LIMIT_CAP));
        // The worker reports its cursor as offset + limit even when that page ended on the last
        // line, so the next offset can sit one past the end of the file. Resuming there returns
        // zero rows with complete:true, which reads as a short file rather than a finished one.
        if (tool === 'inspect_local_file' && integer(data.lineCount) && cursor > Number(data.lineCount)) return undefined;
        return encode(tool, { ...args, offset: cursor, limit });
    }
    return undefined;
}
