/** Decide whether a runtime receipt describes the artifact beside it. */
export declare function provenanceVerdict(receipt: unknown, expected: {
    version: string;
    target: string;
    name: string;
    sha256: string;
}): { ok: true; warning?: string } | { ok: false; problem: string };
