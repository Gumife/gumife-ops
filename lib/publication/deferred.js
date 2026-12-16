/**
 * Why a deferred pass failed, as far as the plugin can tell.
 *
 * A deferred publish has no caller to answer to, and most of its failures are not defects: the host
 * has begun tearing down, so the scope resolves no services and the pass throws "cannot get required
 * service ... in inactive context". The ledger keeps an enumerated `reason`, and every deferred
 * failure shares one, so the distinction has to travel in `action` — the field reserved for what the
 * actor did. Asking the context is steadier than matching the message: a live scope answers (with a
 * service or with nothing), a retired one throws on the way in, which is the same fact that made the
 * pass fail.
 *
 * @param ctx - the context the deferred pass ran on.
 * @returns 'teardown' when the scope can no longer resolve services, otherwise undefined.
 */
export function teardownDeferred(ctx) {
    try {
        // The property accessor is the *required* read: on a retired scope it throws
        // "cannot get required service ... in inactive context", and that is the very call that
        // kills a deferred pass. `ctx.get(name)` is a safe lookup that answers `undefined` for a
        // missing service instead of throwing, so probing with it can never report a teardown —
        // measured: two hosts carrying that version still wrote `at reconcilePass` rows.
        ctx.tools;
        return undefined;
    }
    catch {
        return 'teardown';
    }
}
/**
 * Where a deferred failure died, prefixed to its message.
 *
 * `note` is the one free-text field the ledger keeps, and it carried only the message: a shutdown
 * row could name the symptom ("cannot get required service \"tools\" in inactive context") while
 * every call site in the module could have produced it. The first stack frame names the call that
 * threw, so the next row answers the question without a rebuild. The frame goes first because the
 * ledger clips `note` at 120 characters and a frame is the part worth keeping.
 *
 * @param error - the thrown value, which may carry no stack at all.
 * @param message - the message to keep behind the frame; defaults to `String(error)`.
 * @returns the text to record in `note`.
 */
export function deferredNote(error, message) {
    const text = typeof message === 'string' && message !== '' ? message : String(error);
    const frame = throwingFrame(error);
    return frame === undefined ? text : frame + ' | ' + text;
}
/**
 * The first frame of an error's stack, shortened to `at fn (file:line)`.
 *
 * Only the file's own name is kept: the ledger is read far from the machine that wrote it, and an
 * absolute path spends the 120-character budget on a prefix nobody needs.
 * @param error - the thrown value.
 * @returns the frame, or undefined when the value carries no usable stack.
 */
function throwingFrame(error) {
    const stack = typeof error?.stack === 'string' ? error.stack : '';
    for (const line of stack.split('\n').slice(1)) {
        const match = /^\s*at\s+(.+)$/u.exec(line);
        if (match === null)
            continue;
        const where = match[1].replace(/^file:\/\/\/?/u, '').trim();
        const call = /^(?<name>[^()]*?)\s*\((?<file>[^()]+)\)$/u.exec(where);
        const file = (call?.groups?.file ?? where).trim();
        const name = call?.groups?.name?.trim();
        const basename = file.split(/[\\/]/u).pop() ?? file;
        const short = basename.replace(/:\d+:\d+$/u, '');
        const lineNo = /:(\d+):\d+$/u.exec(file)?.[1];
        const located = short + ':' + (lineNo ?? '?');
        return name === undefined || name === '' ? 'at ' + located : 'at ' + name + ' (' + located + ')';
    }
    return undefined;
}

