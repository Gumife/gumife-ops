/**
 * Try shell runners in order until one answers for itself.
 *
 * Two fast paths exist: a parent shell kept alive between calls (fastest), and the resident worker
 * (fast, and works where a parent cannot start). They used to be an either/or choice, which made
 * the opt-in parent a bet: a host where the parent dies fell all the way back to the host spawn,
 * losing the worker it already had. This keeps the promise the option was sold with - the worst
 * case is the speed it replaced, not worse than it.
 *
 * @module dsh-ops/shells/run-chain
 */

/**
 * Compose runners: the first answer that is not a refusal wins, and the last refusal is returned
 * when every runner declines so the caller still learns why.
 * @param {...(Function|undefined)} runs - `(seed) => Promise<{ unsupported?: boolean }>`.
 * @returns {Function|undefined} one runner, or undefined when there is nothing to try.
 */
export function chainRuns(...runs) {
    const active = runs.filter((run) => typeof run === "function");
    if (active.length === 0)
        return undefined;
    return async (seed) => {
        let last;
        for (const run of active) {
            const answer = await run(seed);
            if (answer?.unsupported !== true)
                return answer;
            last = answer;
        }
        return last;
    };
}
