/**
 * A grant's `present` predicate answers one question: does this activation still deserve the tool.
 * Each publication row supplies its own, and they reach into host state — a sandbox policy lookup, the
 * prompt's presentation mode — so a predicate can fail instead of answering. A failure is not a refusal:
 * one predicate that cannot speak must not mask a later grant that can, or an unreadable policy would
 * silently retract a tool that another row still offers. publish() already holds this rule for
 * `advisor.deferred()`, and this is the same rule for the grants behind it.
 *
 * Returns how many predicates failed so the caller can file a refusal that says which kind it was.
 */
export const admitsAmong = async (matching, activation) => {
    let failed = 0;
    for (const grant of matching) {
        if (!grant.present)
            return { admitted: true, failed };
        try {
            if (await grant.present(activation))
                return { admitted: true, failed };
        }
        catch {
            failed += 1;
        }
    }
    return { admitted: false, failed };
};
