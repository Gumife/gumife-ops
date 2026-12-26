/**
 * Coalesce a burst of `tools/change` notifications into one pass.
 *
 * The host emits `tools/change` for every registration and withdrawal, so a
 * mount that publishes N tools emits N events. Every listener that answers by
 * rebuilding a view -- the replacement registrar rebuilds its definition and the
 * official-tool-hiding scope re-masks every agent -- used to do that work once
 * per event, inside the emitting call. A single tick therefore cost N full
 * passes, and issue #1104 measured the result at 88.5% CPU.
 *
 * This batches the burst: the first request books one deferred pass, later
 * requests in the same tick join it, and a pass that also needs `rotate` keeps
 * that intent instead of dropping it. The deferral matches the existing
 * precedent in `replacements.js`, which reconciles on `setImmediate` for the
 * same reason: the surface is allowed to trail the notification by one tick.
 *
 * A caller that must observe the change synchronously calls its own pass
 * directly; this helper is only for the notification path.
 */
export const createChangeBatch = (run, options = {}) => {
    const schedule = options.schedule ?? setImmediate;
    const cancel = options.cancel ?? clearImmediate;
    let waiting = false;
    let handle;
    let rotating = false;
    let closed = false;
    /** Book one pass for this tick; a second request joins it and reports false. */
    const request = (rotate = false) => {
        if (closed)
            return false;
        // Keep the strongest intent seen in the burst: a rotate outranks a plain pass.
        if (rotate === true)
            rotating = true;
        if (waiting)
            return false;
        waiting = true;
        handle = schedule(() => {
            waiting = false;
            handle = undefined;
            const pass = rotating;
            rotating = false;
            if (closed)
                return;
            run(pass);
        });
        return true;
    };
    /** Drop a booked pass; a notification after this one books nothing. */
    const dispose = () => {
        if (closed)
            return;
        closed = true;
        if (!waiting)
            return;
        waiting = false;
        const booked = handle;
        handle = undefined;
        try {
            cancel(booked);
        }
        catch { /* an already-fired handle needs no cancel */ }
    };
    return { request, dispose, get pending() { return waiting; }, get closed() { return closed; } };
};
