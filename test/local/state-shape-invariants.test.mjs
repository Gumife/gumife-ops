/** Reports that read a JSON file inherit that file's types. A truncated write, a hand edit or a
 * wrong writer can put `null`, an array, a string or a number where an object belongs, and the
 * report must say so rather than throw or print `undefined` / `NaN` where a value belongs.
 *
 * Only the two renderers whose argument comes from `JSON.parse` are covered. `renderDoctor` and
 * `renderDiskStatus` receive a report this process just built, not a parsed file, so requiring
 * them to survive arbitrary JSON would encode a premise that does not hold. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderHealth } from '../../lib/cli/resident.js';
import { renderSmoke } from '../../lib/cli/smoke.js';

// Every JSON value a file can hold. `undefined` is absent: JSON.parse cannot produce it.
const SHAPES = [null, [], "text", 7, {}, { channels: "bash" }, { channels: [{}, {}] }];

const FORBIDDEN = ["undefined", "NaN", "[object Object]"];

function assertHonest(name, text, context) {
    assert.equal(typeof text, "string", name + " returned no text for " + context);
    for (const word of FORBIDDEN)
        assert.equal(text.includes(word), false, name + " printed " + word + " for " + context + ": " + text.slice(0, 200));
}

test("a resident snapshot of any JSON shape renders a report, not a stack trace", () => {
    for (const shape of SHAPES)
        assertHonest("renderHealth", renderHealth(shape, "f"), JSON.stringify(shape));
});

test("a smoke record with damaged fields renders a report, not a stack trace", () => {
    const records = [
        { error: "missing" },
        { error: "the record is not JSON: x" },
        { record: { schema: "dsh-ops/host-smoke@1", ok: false, steps: "many" } },
        { record: { schema: "dsh-ops/host-smoke@1", ok: true, steps: "many" } },
        { record: { schema: "dsh-ops/host-smoke@1", ok: false, steps: [{ ok: false }] } },
    ];
    for (const shape of records)
        assertHonest("renderSmoke", renderSmoke(shape, "f"), JSON.stringify(shape));
});
