/**
 * Decide whether one runtime receipt describes the artifact standing next to it.
 *
 * The receipt is the only record of where a worker binary came from, and `check` compares it to
 * the package it is about to be published in. Three facts must agree exactly — target, executable
 * name and sha256 — and the caller checks a fourth that this file cannot see: the architecture the
 * binary itself claims (PE/ELF/Mach-O headers in `bin/native-runtime.mjs`). The version is the one
 * that can legitimately disagree: a fork that cannot rebuild every target on one host carries
 * upstream prebuilts and accepts them for its own version.
 *
 * That acceptance has to be written down rather than implied by editing `version`, which is what
 * makes a stale acceptance fail: the record names the package version it was accepted for, so the
 * next version bump turns the gate red until someone re-examines the skew. An untouched receipt
 * that simply happens to carry the right `version` still passes without a word.
 *
 * @param receipt - the parsed `provenance.json`.
 * @param expected - the version, target, executable name and digest the package demands.
 * @returns whether the receipt describes this artifact, and why not or what to warn about.
 */
export function provenanceVerdict(receipt, expected) {
    const { version, target, name, sha256 } = expected;
    if (receipt === null || typeof receipt !== 'object' || Array.isArray(receipt))
        return { ok: false, problem: 'the receipt is not a JSON object' };
    if (receipt.target !== target)
        return { ok: false, problem: `the receipt names target ${JSON.stringify(receipt.target)}, not ${JSON.stringify(target)}` };
    if (receipt.executable !== name)
        return { ok: false, problem: `the receipt names executable ${JSON.stringify(receipt.executable)}, not ${JSON.stringify(name)}` };
    if (receipt.sha256 !== sha256)
        return { ok: false, problem: `the recorded sha256 does not match the file (${sha256}); the binary changed without being restaged` };
    if (receipt.version === version)
        return { ok: true };
    const accepted = receipt.accepted_for;
    const upstream = receipt.upstream_version;
    if (accepted !== version) {
        if (typeof accepted === 'string' && accepted !== '')
            return { ok: false, problem: `the receipt was accepted for ${JSON.stringify(accepted)}, but this package is ${version}; re-stage it or record a new acceptance` };
        return { ok: false, problem: `the receipt says version ${JSON.stringify(receipt.version)} and the package says ${JSON.stringify(version)}; re-stage it, or record accepted_for, upstream_version and a note saying where the binary came from` };
    }
    if (typeof upstream !== 'string' || upstream === '' || upstream !== receipt.version)
        return { ok: false, problem: `the receipt is accepted for ${version} but does not say which upstream version the binary is (upstream_version must repeat its own version field)` };
    if (typeof receipt.note !== 'string' || receipt.note.trim() === '')
        return { ok: false, problem: `the receipt is accepted for ${version} without a note explaining where the ${upstream} binary came from` };
    return { ok: true, warning: `${target}: worker is the upstream ${upstream} prebuilt, accepted for ${version} without being rebuilt here` };
}
