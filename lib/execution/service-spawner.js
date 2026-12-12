/** Bind a host service method before calling it.
 *
 * The host hands over class instances. Reading `subprocess.spawn` into a variable calls it
 * detached, so `this` is undefined and the method throws on its private fields - and the one
 * caller that did this swallowed the throw into "resident unsupported", leaving every tool on the
 * one-shot path with nothing in a result to say so. Keeping the binding in one exported place
 * means the smoke test and the fast path cannot drift apart on it again.
 *
 * @module dsh-ops/execution/service-spawner
 */
/**
 * @param {object} subprocess - the host subprocess service (a class instance).
 * @param {Function} [spawn] - an already bound function that wins over the service.
 * @returns {(spec: object) => object} a spawn that keeps `this` on the service.
 */
export function serviceSpawner(subprocess, spawn) {
    if (typeof spawn === "function")
        return spawn;
    return (next) => subprocess.spawn(next);
}
