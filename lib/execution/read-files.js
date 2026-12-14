import path from 'node:path';
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
/** Resolve every range against this invocation's cwd; retain unknown fields for kernel validation. */
export function resolveReadFiles(args, cwd) {
    if (!record(args))
        return { error: 'files must contain 1-32 file ranges.' };
    // The official `read` tool this one replaces takes ONE range as `file_path` (older guidance says
    // `path`) plus offset and limit. Replacing a tool means accepting the shape its own schema taught
    // the model: without this branch every such call died on the argument check in one millisecond.
    // The conversion stays narrow - it only runs when no `files` array was given at all.
    let entries = args.files;
    if (entries === undefined) {
        const named = typeof args.path === 'string' && args.path.length > 0 ? args.path : undefined;
        const official = typeof args.file_path === 'string' && args.file_path.length > 0 ? args.file_path : undefined;
        if (named !== undefined && official !== undefined && named !== official)
            return { error: 'path and file_path disagree; pass one of them, or a files array.' };
        const single = named ?? official;
        if (single !== undefined)
            entries = [{ path: single, offset: args.offset, limit: args.limit }];
    }
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 32)
        return { error: 'files must contain 1-32 file ranges.' };
    const files = [];
    for (const [index, input] of entries.entries()) {
        if (!record(input) || typeof input.path !== 'string' || input.path.length === 0 || input.path.includes('\0')) {
            return { error: `files[${index}].path must be a non-empty path.` };
        }
        const file = { ...input, path: path.resolve(cwd, input.path) };
        for (const key of ['offset', 'limit'])
            if (file[key] === null || file[key] === undefined)
                delete file[key];
        files.push(file);
    }
    return { files };
}
