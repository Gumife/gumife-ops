// `persistentShell` used to be accepted only by the core resolver, so a mode row could not carry
// it: the key was rejected and the whole row was refused. This pins the way a mode row sets it.
import test from "node:test";
import assert from "node:assert/strict";
import { resolveModeConfig } from "../../lib/presets/config.js";

test("a mode row can ask for the parent shell", () => {
    const resolved = resolveModeConfig({ bashPath: "C:\\Program Files\\Git\\bin\\bash.exe", persistentShell: true }, "ptc");
    assert.equal(resolved.persistentShell, true);
    assert.equal(resolved.bashPath, "C:\\Program Files\\Git\\bin\\bash.exe");
});

test("the parent shell stays off unless a mode row asks", () => {
    assert.equal(resolveModeConfig({}, "ptc").persistentShell, false);
});

test("an unknown key is still refused, so the new key did not loosen the check", () => {
    assert.throws(() => resolveModeConfig({ persistentShell: true, notAKey: 1 }, "ptc"), /unknown key\(s\) "notAKey"/);
});
