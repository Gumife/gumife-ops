// The bundled Windows payload is the only bash every install is guaranteed to have, so the two
// behaviours that depend on where it may write are documented and pinned here: a doc claim that no
// test can fail will drift.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { payloadTempBase } from "./payload-temp.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const niu = join(root, "runtime", `${process.platform}-${process.arch}`, "niubash", "niu.exe");
const skip = process.platform !== "win32" || !existsSync(niu) ? "the bundled payload ships for win32-x64 only" : false;

/** Run one command under the bundled payload with an explicit TEMP/TMP pair. */
function run(code, temp) {
    return spawnSync(niu, ["-c", code], { encoding: "utf8", env: { ...process.env, TEMP: temp, TMP: temp } });
}

/** niu writes through TEMP itself, so niu decides where the fixture may live; <() is the probe. */
function niuBase() {
    return payloadTempBase((directory) => run("grep hi <(echo hi)", directory).status === 0, "niu");
}

// The payload builds /dev/fd/N for <( ) under the Windows TEMP variable, so a confined shell whose
// TEMP is a POSIX path such as /tmp gets no path at all. Both halves are pinned: the claim is about
// where it writes, not about a missing feature.
test("process substitution works when TEMP is writable and fails when it is not", { skip }, () => {
    const dir = mkdtempSync(join(niuBase(), "ops-niu-procsub-"));
    try {
        const ok = run("grep hi <(echo hi)", dir);
        assert.equal(ok.status, 0, "with a writable TEMP <( ) is a real path: " + (ok.stderr ?? ""));
        assert.equal((ok.stdout ?? "").trim(), "hi");
        const broken = run("grep hi <(echo hi)", "/tmp");
        assert.match(broken.stderr ?? "", /\/dev\/fd\/\d+/, "a POSIX TEMP leaves /dev/fd/N missing");
        assert.equal((broken.stdout ?? "").trim(), "", "the match must not appear when the path is missing");
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("sort follows the same rule: a writable TEMP or no sort at all", { skip }, () => {
    const dir = mkdtempSync(join(niuBase(), "ops-niu-sort-"));
    try {
        const ok = run("printf 'b\\nA\\n' | sort | tr '\\n' ','", dir);
        assert.equal(ok.status, 0, "a writable TEMP is enough: " + (ok.stderr ?? ""));
        assert.equal((ok.stdout ?? "").trim(), "A,b,");
        // The second half pins what this host can show. `/tmp` is a TEMP this payload cannot
        // write to on the maintainer's machine and a usable path on a GitHub runner, so a
        // successful sort there is the environment differing, not a claim failing.
        const broken = run("printf 'b\\nA\\n' | sort", "/tmp");
        if (broken.status === 0) {
            assert.equal((broken.stdout ?? "").trim(), "A,b,", "a usable TEMP still sorts in order");
            return;
        }
        // The wording belongs to whichever sort answered: one build reports "temporary file",
        // another exits non-zero with nothing on stderr at all. The property under test is the
        // status above, so the wording is only checked when the tool said something.
        if ((broken.stderr ?? "").trim() !== "")
            assert.match(broken.stderr, /temporary file/u);
        assert.equal((broken.stdout ?? "").trim(), "", "the match must not appear when the path is missing");
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("both shells docs state the TEMP dependency", () => {
    const en = readFileSync(join(root, "docs", "shell-coexistence.md"), "utf8");
    const zh = readFileSync(join(root, "docs", "Bash与PowerShell共存.md"), "utf8");
    for (const text of [en, zh]) {
        assert.match(text, /TEMP/, "the doc names the variable the payload reads");
        assert.match(text, /dev\/fd/, "the doc names the path process substitution needs");
    }
    // The rule is the direction, not the variable name: "reads TMPDIR" would be the opposite claim.
    assert.match(en, /ignores `TMPDIR`/, "the English doc says TMPDIR is not what the payload reads");
    assert.match(zh, /不读 `TMPDIR`/, "the Chinese doc says the same");
});
