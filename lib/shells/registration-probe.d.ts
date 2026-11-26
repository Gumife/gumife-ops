/** Whether a registration this module made is still the tool an Agent's view resolves. */
/**
 * Whether this module's own registration is still observable for a session.
 *
 * A recorded `published` flag is the publisher's bookkeeping, not host state: when a
 * rebuild drops the Agent's registered tool the flag stays true and a pass that trusts
 * it skips the session that needs republishing. An adapter that cannot answer — no
 * `get`, or a probe that throws — reports "visible" so a probe limitation cannot turn
 * into republishing on every pass.
 */
export declare function registrationVisible(tools: {
    get?: (name: string, agent: unknown) => unknown;
} | undefined, agent: unknown, name: string): boolean;
