/**
 * Contain a host lifecycle listener.
 *
 * `agent/created` runs inside the host's serial creation dispatch: that loop awaits
 * every listener in turn and catches nothing, so one rejection aborts the whole
 * creation and starves every listener queued behind it. `agent/disposed` is emitted
 * with no waiter at all, so a rejection there surfaces as an unhandled rejection and
 * the boot watchdog ends the process. Neither event is a place to throw: an attachment
 * that fails belongs to that one attachment, not to the agent and not to the process.
 *
 * `report` receives the error, the label and the original arguments; its own failure
 * is swallowed, because a broken logger must not resurrect the rejection we contained.
 */
export const containListener = (label, report, listener) => async (...args) => {
    try {
        return await listener(...args);
    }
    catch (error) {
        try {
            report?.(error, label, args);
        }
        catch {
            // Containment is the contract; reporting is best effort.
        }
        return undefined;
    }
};
