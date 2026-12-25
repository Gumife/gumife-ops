/** The public surface is a budget, not a habit.
 *
 * 1,082 exports had accumulated, 184 of which nothing outside their own file ever used: dead
 * helpers kept after a refactor, and internals advertised as API. That sprawl is invisible in
 * review because each addition is one line. This test makes the total visible (a budget, so an
 * addition costs a deliberate bump) and makes an unreferenced export a failure, because an
 * export nobody imports is either dead code or a promise the module never keeps.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// 900 -> 902: lib/delivery-gate/child-env.js exports `scrubReason` and `scrubbedEnv`. The script
// environment is now part of the contract (docs/delivery-gate.md), so both are named rather than
// folded into one function that would have to be unit-tested through gate.js.
// 930 -> 931: lib/publication/replacements.js exports `restrictionTargets`. 0.3.0 has no
// `when`, so the replacement decision moved from an activation predicate to a scope
// restriction; the decision is named rather than folded into the controller because
// test/local/replacement-restrict.test.mjs pins it directly.
// 931 -> 933: lib/execution/spill.js exports `CHARS_PER_TOKEN` and `SPILL_THRESHOLD_TOKENS`. The
// budget is a token estimate now, and both halves are named so a test can derive the byte threshold
// instead of hard-coding 48 KiB. 933 -> 934: the host adapter exports `projectedNames()`, the one
// place that may read the registry's enumeration view.
// 946 -> 947: lib/kernel/tool-usage.js exports `outcomeFailure`, the one place that decides which
// failure fields a usage line keeps. Both writers (files.js, monitored.js) spread it, and the
// summary counts the codes it produces.
// 945 -> 946: lib/publication/deferred.js exports `deferredNote`, the one place that turns a
// deferred failure into a note with the frame that threw in front of its message. Three catch
// sites and doctor read the same text, so it is named rather than repeated inline.
// 942 -> 945: lib/presets/preset-source.js exports `presetSourceFile`, `readPresetSource` and
// `recordPresetSource`. This host persists none of `ctx.logger`, so the preset source that decides
// which OPS mode mounts had no way to be read back; the record is a file with its own reader, and
// doctor reads the same functions rather than parsing the file itself.
// 948 -> 949: lib/cli/doctor.js exports `diskSummary`, the one place that decides what the disk
// line says about a walk that hit its entry cap; the check and its test both read that text
// instead of each formatting the same numbers.
// 947 -> 948: lib/shells/persistent-shell.js exports `deathCode`, the one place that turns the
// exit status of a dead parent into a bounded word for the ledger; the adapter, the refusal
// window and the tests all read that decision instead of each spelling it themselves.
// 941 -> 942: lib/publication/deferred.js exports `teardownDeferred`, the one place that decides
// whether a deferred failure happened because its scope was already retired; the three catch sites
// and doctor both read that decision instead of matching messages (or of guessing from timing).
// 940 -> 941: lib/execution/provenance.js exports `buildReceipt`, the one place that decides which
// receipt fields a build replaces and which hand-written ones survive; bin/native-runtime.mjs and
// test/local/provenance-receipt-merge.test.mjs both call it, so it is named rather than inlined.
// 950 -> 951: lib/execution/spill.js exports `estimatedTokens`. The spill budget is a token
// estimate, and measuring UTF-16 length let a Chinese receipt of 29,000 characters - about 21,000
// tokens - stay inline against an 8,000-token budget. The estimator is named so the test can pin
// the two units to each other.
// 951 -> 953: lib/cli/shape.js exports `kindOf` and `counted`. Four reports now have to say what a
// damaged value is and whether a counter was recorded at all, and the two answers belong in one
// place rather than copied into each renderer.
/** Raised by one for `outcomePaged` (the ledger records whether a page offered more, which the
 * usage history needs to measure a page ratio). Raised by five in 2026-12 for `lib/result-budget.js` (one module now owns the inline budget,
 * the tail size and the per-stream cap that used to be three unrelated constants), and by two for
 * `lib/disk-config.js` (the disk schema moved out of the ownership registry so the kernel stops
 * importing a feature). Both are moves, not new surface. Raised by one for
 * `DEFAULT_OUTPUT_BUDGET_BYTES`: the worker's default page budget and its hard ceiling were the
 * same number, and telling them apart needs a second exported constant that callers can pass. */
// 974 -> 975: lib/presets/preset-sync.js exports `derivedDrift`, the check script's only way to
// see a hand edit under an intact header. Named here because it is the surface the test guards.
// 975 -> 976: `lib/client/detail.js` exports `namesBundle`. Two other client surfaces decided
// "is the companion installed" with a substring test on the package id, so a fork whose id merely
// contained it read as present. Sharing the boundary matcher removes the duplicate rather than
// adding a capability.
// 976 -> 977: the boundary matcher's implementation moved to `lib/client/row-schema.js` as
// `namesPackage(value, id)`. `detail.js` keeps the thin `namesBundle` binding its two callers
// import, so there is still one implementation; the move exists because `detail.js` imports
// react and a node test cannot load it, which is why this matcher had no coverage at all.
// 977 -> 981: the Niubash payload can now arrive by download, so four names joined the surface:
// `lib/shells/tar-read.js` exports `readTarGz` (the plugin has no dependencies and cannot shell
// out to tar, so the archive is read here), `lib/shells/niubash-fetch.js` exports
// `provisionedNiubashRoot` and `ensureNiubashPayload`, and `lib/cli/niubash.js` exports
// `commandNiubash`, which is the entry that keeps the other three used outside their own files.
const BUDGET = 981;
const IDENTIFIER = /[A-Za-z_$][A-Za-z0-9_$]*/g;
const DECLARATION = /^export\s+(?:async\s+)?(?:function|class|const|let)\s+([A-Za-z0-9_$]+)/gm;

function walk(dir, filter, out = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            walk(full, filter, out);
            continue;
        }
        if (filter(entry.name, full))
            out.push(full);
    }
    return out;
}

const isSource = (name) => name.endsWith('.js') && !name.endsWith('.d.ts');
// scripts/mutate-gates.mjs names the identifiers it introduces on purpose (that is its data), so
// counting its text as usage would let the harness vouch for the very export it is meant to expose.
const MUTATION_TABLE = 'mutate-gates.mjs';
const isProseOrCode = (name, full) => /\.(js|mjs|cjs|md|ts|json)$/.test(name) && !full.includes('target') && !full.includes(MUTATION_TABLE);

function countIdentifiers(text) {
    const counts = new Map();
    for (const [identifier] of text.matchAll(IDENTIFIER))
        counts.set(identifier, (counts.get(identifier) ?? 0) + 1);
    return counts;
}

/** Every export, with how often its name is used outside the file that declares it. */
function surface() {
    const libFiles = walk('lib', isSource);
    const own = new Map();
    const exports = [];
    for (const file of libFiles) {
        const text = readFileSync(file, 'utf8');
        own.set(file, countIdentifiers(text));
        DECLARATION.lastIndex = 0;
        let match;
        while ((match = DECLARATION.exec(text)) !== null)
            exports.push({ file, name: match[1] });
    }
    const elsewhere = new Map();
    for (const file of libFiles) {
        const counts = own.get(file);
        for (const [name, count] of counts)
            elsewhere.set(name, (elsewhere.get(name) ?? 0) + count);
    }
    const outside = new Map();
    // Prose does not use an export: a changelog entry that names one must not keep it alive.
    const outer = ['bin', 'test', 'scripts']
        .flatMap((dir) => walk(dir, isProseOrCode))
        .map((file) => readFileSync(file, 'utf8'))
        .join('\n');
    for (const [name, count] of countIdentifiers(outer))
        outside.set(name, count);
    return exports.map((entry) => ({
        ...entry,
        references: (elsewhere.get(entry.name) ?? 0) - (own.get(entry.file).get(entry.name) ?? 0) + (outside.get(entry.name) ?? 0),
    }));
}

test('the lib export surface stays inside its budget', () => {
    const names = surface();
    assert.ok(names.length <= BUDGET,
        'lib exports ' + names.length + ' names, budget ' + BUDGET
        + ' - export only what another module or the package needs, and bump the budget in the same change');
});

test('every export is used somewhere outside the file that declares it', () => {
    const orphans = surface().filter((entry) => entry.references === 0);
    assert.deepEqual(orphans.map((entry) => entry.file + ':' + entry.name), [],
        'these exports are declared but nothing outside their own file uses them: delete them or stop exporting them');
});
