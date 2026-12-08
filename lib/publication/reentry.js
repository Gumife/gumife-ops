/** Registry writes share one refusal window across all rows in a host root. */
import { rootOf } from '../adapter/dsh/root.js';
import { publicationRecord } from './publication-ledger.js';
const REFUSAL = 'session append cannot reenter while another append is being published';
const delays = [25, 100, 400, 1000];
// Cordis FiberState.UNLOADING rejects effects even while uid is retained for restart.
const UNLOADING = 5;
/**
 * Whether a publication owner can still apply effects.
 *
 * A restart keeps the fiber identity but enters Cordis UNLOADING, which refuses
 * new effects: the same liveness rule must gate every registration attempt and
 * every cached controller entry, or a cancelled lease is mistaken for a shadow.
 */
export function publicationOwnerLive(ctx) {
    return ctx.fiber.uid !== null && ctx.fiber.state !== UNLOADING;
}
export function publicationError(error) {
    try {
        if (error !== null && typeof error === 'object' && 'message' in error)
            return String(error.message);
        return String(error);
    }
    catch {
        return '<unprintable publication error>';
    }
}
export function appendReentry(error) { return publicationError(error).includes(REFUSAL); }
/** Admission outcome. Later withdrawal leaves the original readiness verdict intact. */
const queues = new WeakMap();
const registrations = new WeakMap();
function rejectAdmission(work, state, error) {
    if (work.state !== 'pending')
        return;
    work.state = state;
    work.reason = error;
    work.reject(error);
}
const cancel = (work, reason) => {
    work.wanted = false;
    rejectAdmission(work, 'cancelled', new Error(reason));
};
function inactiveEffect(error) {
    try {
        return error !== null && typeof error === 'object' && 'code' in error && error.code === 'INACTIVE_EFFECT';
    }
    catch {
        return false;
    }
}
function queueFor(ctx) {
    const root = rootOf(ctx);
    const existing = queues.get(root);
    if (existing) {
        existing.retain(ctx);
        return existing;
    }
    const pending = new Set();
    let timer;
    let busy = false, stopped = false, rootOwned = false, level = 0, refusals = 0, reported = 0, warnings = 0, lastWarning = -Infinity;
    const owners = new Set();
    const warn = (message) => { root.logger.warn(message); };
    const arm = () => {
        if (timer || !pending.size)
            return;
        timer = setTimeout(() => { timer = undefined; flush(); }, delays[Math.min(level++, delays.length - 1)]);
        timer.unref?.();
    };
    const flush = (propagate) => {
        if (busy || timer)
            return;
        busy = true;
        try {
            // Leave a refusing operation at the front. A later replacement must not
            // race its owed withdrawal and hit the host's same-layer duplicate check.
            for (const work of pending) {
                if (stopped && work.wanted)
                    cancel(work, 'Publication root disposed');
                work.running = true;
                try {
                    if (work.wanted && !work.undo) {
                        if (!work.active())
                            cancel(work, 'Publication owner inactive before registration');
                        else {
                            work.undo = work.apply();
                            if (!work.active())
                                cancel(work, 'Publication owner inactive during registration');
                            else if (work.wanted) {
                                work.state = 'settled';
                                work.resolve();
                            }
                            else
                                cancel(work, 'Publication cancelled during registration');
                        }
                    }
                    if (!work.wanted && work.undo) {
                        work.undo();
                        work.undo = undefined;
                    }
                    pending.delete(work);
                }
                catch (error) {
                    if (!work.active() && !work.undo && inactiveEffect(error)) {
                        cancel(work, 'Publication owner inactive during registration');
                        pending.delete(work);
                        continue;
                    }
                    if (appendReentry(error)) {
                        pending.add(work);
                        ++refusals;
                        const now = performance.now();
                        if (now - lastWarning >= 1000) {
                            warn(`dsh-ops: registry publication deferred: ${REFUSAL}; ${refusals - reported - 1} earlier refusal(s) suppressed`);
                            lastWarning = now;
                            reported = refusals;
                            ++warnings;
                        }
                        arm();
                        return;
                    }
                    pending.delete(work);
                    rejectAdmission(work, 'failed', error);
                    // Configuration/readiness errors never enter the refusal retry loop.
                    if (work === propagate)
                        throw error;
                    warn(`dsh-ops: deferred registry publication failed: ${publicationError(error)}`);
                }
                finally {
                    work.running = false;
                }
            }
            if (!pending.size) {
                if (refusals)
                    warn(`dsh-ops: registry publication recovered after ${refusals} refusal(s) (${refusals - warnings} suppressed)`);
                level = 0;
                refusals = 0;
                reported = 0;
                warnings = 0;
                lastWarning = -Infinity;
                if (stopped && queues.get(root) === queue)
                    queues.delete(root);
            }
        }
        finally {
            busy = false;
        }
    };
    const queue = { pending, retain(owner) {
            if (rootOwned || owners.has(owner.fiber))
                return;
            owners.add(owner.fiber);
            try {
                owner.effect(() => () => {
                    owners.delete(owner.fiber);
                    if (!rootOwned && !owners.size)
                        teardown();
                }, 'dsh-ops: registry refusal queue');
                // A new live fallback owner inherits the same queue and its owed withdrawals.
                if (publicationOwnerLive(owner))
                    stopped = false;
            }
            catch (error) {
                owners.delete(owner.fiber);
                throw error;
            }
        }, submit(work, immediate) {
            if (stopped && work.wanted)
                cancel(work, 'Publication root disposed');
            if (!work.wanted && !work.undo && !work.running) {
                pending.delete(work);
                publicationRecord({ kind: 'error', layer: 'replace', site: 'reentry:queue', reason: 'cancelled', action: 'before-registration' });
                cancel(work, 'Publication cancelled before registration');
            }
            else
                pending.add(work);
            if (!pending.size && timer) {
                clearTimeout(timer);
                timer = undefined;
                level = 0;
            }
            if (immediate)
                flush(work);
            else
                flush();
        } };
    queues.set(root, queue);
    const teardown = () => {
        stopped = true;
        if (timer)
            clearTimeout(timer);
        timer = undefined;
        let disposed = 0;
        for (const work of pending) {
            if (work.wanted)
                ++disposed;
            cancel(work, 'Publication root disposed');
            if (!work.undo && !work.running)
                pending.delete(work);
        }
        if (disposed)
            publicationRecord({ kind: 'error', layer: 'replace', site: 'reentry:queue', reason: 'cancelled', action: 'root-disposed', tools: disposed });
        // Stopping publication must not discard exact undo operations owed to the registry.
        if (!pending.size && queues.get(root) === queue)
            queues.delete(root);
        flush();
    };
    // The queue belongs to the root, but dsh-tui's root-capability guard refuses
    // `root.effect` from a plugin activation, which the native-tools row is. The
    // caller's own lifetime hook keeps the queue teardown reachable there.
    try {
        try {
            root.effect(() => teardown, 'dsh-ops: registry refusal queue');
            rootOwned = true;
        }
        catch {
            queue.retain(ctx);
        }
    }
    catch (error) {
        teardown();
        throw error;
    }
    return queue;
}
/**
 * Retain the exact scoped registry action and undo. Only a host append refusal
 * is deferred; ordinary errors remain synchronous for lifecycle rollback.
 * A queued registration is not visible/admitted until the host accepts it.
 * Disposed owners return a tracked cancelled lease; readiness never reports success.
 * Cancel before disposing a row so pending work can never revive its context.
 */
export function publicationRegistration(ctx, apply) {
    let resolve, reject;
    const ready = new Promise((yes, no) => { resolve = yes; reject = no; });
    // Synchronous grant changes cannot await publication. Lifecycle callers can
    // still await this original promise and roll back a later permanent failure.
    void ready.catch(() => { /* lifecycle callers await the original rejection */ });
    const work = { wanted: true, state: 'pending', active: () => publicationOwnerLive(ctx), apply, ready, resolve, reject };
    let lifetime;
    const dispose = () => { lifetime?.(); };
    registrations.set(dispose, work);
    if (!work.active()) {
        cancel(work, 'Publication owner inactive before registration');
        return dispose;
    }
    let queue;
    try {
        queue = queueFor(ctx);
        lifetime = ctx.effect(() => () => { work.wanted = false; queue.submit(work, true); }, 'dsh-ops: registry publication lease');
    }
    catch (error) {
        if (!work.active() && inactiveEffect(error)) {
            cancel(work, 'Publication owner inactive before registration');
            return dispose;
        }
        rejectAdmission(work, 'failed', error);
        throw error;
    }
    try {
        queue.submit(work, true);
    }
    catch (error) {
        dispose();
        throw error;
    }
    return dispose;
}
/**
 * Verdict of one tracked registration handle.
 *
 * Cancellation and failure both look like "not pending" to a boolean, but only
 * `settled` means the host accepted the registration: a cancelled or failed lease
 * never became visible, so a controller must not cache it as a live entity.
 */
export function publicationLeaseState(dispose) {
    return registrations.get(dispose)?.state ?? 'failed';
}
/** Why a cancelled or failed lease never became live. */
export function publicationLeaseError(dispose) {
    const work = registrations.get(dispose);
    if (work === undefined)
        return new Error('Publication lease is not tracked');
    return work.state === 'failed' || work.state === 'cancelled'
        ? work.reason
        : new Error('Publication lease has no recorded rejection');
}
/**
 * Immediate verification must wait for an owed registry write to settle.
 *
 * Only a still-pending registration is reported. Cancelled and failed leases are
 * not pending either, so callers that must distinguish them use
 * `publicationLeaseState` rather than treating `false` as "landed".
 */
export function publicationPending(dispose) {
    return publicationLeaseState(dispose) === 'pending';
}
export function publicationReady(dispose) {
    return registrations.get(dispose)?.ready ?? Promise.resolve();
}
