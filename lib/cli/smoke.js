/**
 * `dsh-ops smoke`: the one proof the plugin ran at mount time, and what it found.
 *
 * The fast path can stop being used without changing a single tool answer, so the only visible
 * symptom is a slower call. This command reads the record the mount wrote and names the step that
 * failed instead of leaving "the resident worker is not being used" to be discovered by feel.
 *
 * @module dsh-ops/cli/smoke
 */
import { readSmoke, smokeFile } from "../execution/host-smoke.js";

/**
 * Render one smoke record for a terminal.
 * @param result - { record } or { error } as readSmoke returns it.
 * @param file - where it was read from, or undefined when recording is off.
 * @returns the report text.
 */
export function renderSmoke(result, file) {
    const lines = ["host smoke", "  record     " + String(file ?? "(recording is off)")];
    const record = result?.record;
    // A null in the record slot is "no record", the same as an absent one: readSmoke leaves the
    // field out, but the renderer is also called with hand-built results and `null` must not be
    // treated as a record whose fields can be read.
    if (record === undefined || record === null) {
        lines.push("  " + String(result?.error ?? "no record"));
        return lines.join("\n");
    }
    lines.push("  written    " + String(record.at ?? "unknown") + ", pid " + String(record.pid ?? "?"));
    if (typeof record.skipped === "string")
        lines.push("  skipped    " + record.skipped);
    else if (record.ok === true)
        lines.push("  result     ok: " + String(Array.isArray(record.steps) ? record.steps.length : "(no step list)") + " steps in " + String(record.totalMs ?? 0) + " ms");
    else
        lines.push("  result     FAILED: " + String(record.error ?? failingStep(record)));
    if (Array.isArray(record.steps) && record.steps.length > 0)
        lines.push("  steps      " + record.steps.map(renderStep).join("\n             "));
    return lines.join("\n");
}

function renderStep(entry) {
    let line = String(entry?.step ?? "?").padEnd(10) + (entry?.ok === true ? "ok  " : "FAIL") + " " + String(entry?.ms ?? 0) + " ms";
    if (typeof entry?.reply === "string")
        line += " (" + entry.reply + ")";
    if (entry?.ok !== true && typeof entry?.error === "string")
        line += " - " + entry.error;
    return line;
}

/** The first failing step, said in one line: the record itself carries the detail below it. */
function failingStep(record) {
    // A record is JSON on disk and the schema string is no proof of its fields: a string in
    // `steps` made this throw "(record.steps ?? []).find is not a function", which is a message
    // about this code, not about the host.
    if (!Array.isArray(record.steps))
        return "the record keeps no step list (" + (record.steps === undefined || record.steps === null ? "absent" : typeof record.steps) + "), so no failing step can be named";
    const bad = record.steps.find((entry) => entry?.ok !== true);
    if (bad === undefined)
        return "no step failed, but the record is not ok";
    return String(bad?.step ?? "a step") + " failed: " + String(bad?.error ?? "no reason recorded");
}

/**
 * Run `dsh-ops smoke`.
 * @param options - { json }.
 * @returns the exit code: 0 for a missing record or a passing one, 1 for a failed proof or a
 *          switched-off record, 2 is never returned here.
 */
export function commandSmoke(options = {}) {
    const file = smokeFile();
    if (file === undefined) {
        console.error("dsh-ops smoke: recording is switched off (DSH_OPS_SMOKE_FILE=off)");
        return 1;
    }
    const result = readSmoke(file);
    if (options.json === true) {
        process.stdout.write(JSON.stringify({ file, ...result }, null, 2) + "\n");
    }
    else {
        console.log(renderSmoke(result, file));
    }
    if (result.record === undefined || result.record === null)
        return result.error === "missing" ? 0 : 1;
    return result.record.ok === true ? 0 : 1;
}
