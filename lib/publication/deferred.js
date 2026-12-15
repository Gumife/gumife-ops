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
        ctx.get('tools');
        return undefined;
    }
    catch {
        return 'teardown';
    }
}
