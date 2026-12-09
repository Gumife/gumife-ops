/** Host probes may never resolve. Only their inheritance family may wait for them. */
export interface Reconciliation {
    signal: AbortSignal;
    current(): boolean;
    wait<T>(promise: Promise<T>): Promise<T>;
}
    forget(member: K): void;
    version: (member: K) => unknown;
    run(members: Iterable<K>, action: (work: Reconciliation) => Promise<void>): Promise<void>;
    drain(member: K): Promise<boolean>;
    stop(): Promise<void>;
};
