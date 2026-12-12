// A preset row that owns `bashPath` has to be able to opt into the parent shell too: the option used
// to stop at the mode sections, so a preset deployment could not turn it on at all.
import test from "node:test";
import assert from "node:assert/strict";
import { resolveIntegrationConfig } from "../../lib/consumer/options.js";

test("a preset carries persistentShell into its resolved core config", () => {
    const resolved = resolveIntegrationConfig({ preset: "unrestricted", shell: true, bashPath: "C:\\Program Files\\Git\\bin\\bash.exe", persistentShell: true });
    assert.equal(resolved.core.persistentShell, true);
    assert.equal(resolved.core.bashPath, "C:\\Program Files\\Git\\bin\\bash.exe");
});

test("the option stays off when a preset does not ask for it", () => {
    const resolved = resolveIntegrationConfig({ preset: "unrestricted", shell: true });
    assert.equal(resolved.core.persistentShell, false);
});

test("a non-boolean persistentShell is refused instead of coerced", () => {
    assert.throws(() => resolveIntegrationConfig({ preset: "unrestricted", persistentShell: "yes" }), /persistentShell must be a boolean/);
});
