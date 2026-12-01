/** Text of a thrown value, without inventing a message for non-errors. */
function text(error) {
    return error instanceof Error ? error.message : String(error);
}
/**
 * Build the row's `internal/update` handler.
 *
 * Cordis hands a non-global `internal/update` listener to the plugin's own fiber
 * and only restarts the plugin when the chain falls through to the Loader's
 * `next`. Returning a settled promise therefore keeps the running mount while the
 * callback has already re-pointed the values the plugin reads.
 *
 * @param options - the four things this decision needs.
 * @param options.isHot - whether the saved row is representable without a remount.
 * @param options.adopt - apply the saved row; `{ ok: false, reason }` means give up.
 * @param options.accept - record the saved row as the one that is running.
 * @param options.log - diagnostic sink; must not throw.
 * @returns the listener: `(next, proceed) => void | Promise<void>`.
 */
export function createHotRowHook({ isHot, adopt, accept, log }) {
    return function handleUpdate(next, proceed) {
        const giveUp = (reason) => {
            try {
                log?.('reload: ' + reason);
            }
            catch {
                // A broken logger must not change the reload decision.
            }
            return typeof proceed === 'function' ? proceed() : undefined;
        };
        if (typeof proceed !== 'function')
            return undefined;
        let hot;
        try {
            hot = isHot(next) === true;
        }
        catch (error) {
            return giveUp('change detection failed: ' + text(error));
        }
        if (!hot)
            return giveUp('the saved row moves more than its hot keys');
        let result;
        try {
            result = adopt(next);
        }
        catch (error) {
            return giveUp('adoption failed: ' + text(error));
        }
        if (result === undefined || result === null || result.ok !== true)
            return giveUp(result?.reason ?? 'adoption refused the saved row');
        try {
            accept(next);
        }
        catch (error) {
            return giveUp('recording the saved row failed: ' + text(error));
        }
        try {
            log?.('adopted the saved row in place');
        }
        catch {
            // The adoption already happened; a logger failure is not a reason to reload.
        }
        // A settled promise stops the chain: cordis treats a returned value as
        // "handled" and publishes the new config without restarting the plugin.
        return Promise.resolve();
    };
}
