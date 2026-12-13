import { matchesDefinition } from '../adapter/dsh/host-capabilities.js';

/**
 * Whether a host may run the definition a publication registered.
 *
 * 0.2.x can prove it exactly: the host hands over the captured tool set it admitted for this
 * call, and the host's executable lookup answers with the definition that set
 * resolves. A different object means the call is running against a stale or foreign
 * registration, and the publication refuses instead of serving the wrong tool.
 *
 * 0.3.0 removed both halves of that proof: there is no captured set and no `executable()`.
 * Its registry views answer for the *caller*, so a PTC step sees only the outer tool while an
 * official root view shows the host catalog; neither contains the inner publication. Asking
 * the registry would therefore refuse every call, which is exactly what happened when the
 * host moved to 0.3.0 (ops_stat answered PUBLICATION_IDENTITY_MISMATCH while ops_bash, which
 * does not publish through this path, kept working). What remains provable there is that this
 * call reached the live registration: the same closure the publication currently owns and has
 * not withdrawn. That is weaker than the captured-set check, and it is the strongest
 * statement the host still supports.
 */

/**
 * Decide one dispatch.
 * @param {{ toolSet?: object, executable?: unknown, definition?: object, next?: object, retired?: boolean }} input
 *   the execution context pieces plus the publication state.
 * @returns {boolean} whether the call may proceed.
 */
export function admitsDefinition(input) {
    const { tools, agent, toolSet, definition, next, retired } = input;
    if (retired || definition !== next)
        return false;
    return matchesDefinition({ tools, agent, toolSet, name: next?.name, definition: next });
}
