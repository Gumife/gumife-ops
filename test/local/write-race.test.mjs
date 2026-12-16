/** Optimistic concurrency has to survive real concurrency. Several processes that observed the
 * same revision may each decide their view is current; exactly one may win, and every other must
 * be told REVISION_CONFLICT instead of "completed" over a value it never saw. The assertions are
 * one-sided - at most one winner - so they can only fail when the guarantee is broken, never
 * because a machine was slow. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const WORKER = join(ROOT, 'native', 'target', 'release', 'dsh-ops-worker.exe');
const usable = process.platform === 'win32' && existsSync(WORKER);

const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** One worker process, one frame, the first answer line. */
function call(root, tool, args) {
    return new Promise((resolve) => {
        const child = spawn(WORKER, ['--serve'], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
        const frame = JSON.stringify({ version: 1, requestId: tool + Math.random().toString(16).slice(2), component: "file",
            budget: { timeoutMs: 20_000, maxBytes: 131_072 },
            request: { root, scope: "race", tool, args, read_only: false, deny_roots: [], deny_credential_names: true } });
        let buffer = "";
        let settled = false;
        const finish = (value) => {
            if (settled)
                return;
            settled = true;
            child.kill();
            resolve(value);
        };
        child.stdout.on("data", (chunk) => {
            buffer += chunk.toString("utf8");
            const newline = buffer.indexOf("\n");
            if (newline === -1)
                return;
            try {
                finish(JSON.parse(buffer.slice(0, newline)));
            }
            catch {
                finish({ status: "unparsed", raw: buffer.slice(0, 120) });
            }
        });
        child.on("error", (error) => finish({ status: "spawn-failed", message: String(error?.message ?? error) }));
        setTimeout(() => finish({ status: "no-answer" }), 25_000).unref();
        child.stdin.write(frame + "\n");
    });
}

function workspace(name) {
    const root = join(ROOT, "native", "target", "race-" + name);
    // A worker this test killed may still hold its working directory for a moment, and Windows
    // refuses to remove it until that handle closes.
    rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    mkdirSync(root, { recursive: true });
    return root;
}

test("concurrent writers with one observed revision produce exactly one winner", { skip: !usable }, async () => {
    const root = workspace("write");
    try {
        const target = join(root, "target.txt");
        writeFileSync(target, "base\n");
        const revision = sha(target);
        const answers = await Promise.all(Array.from({ length: 5 }, (_, index) => call(root, "write_file",
            { path: target, content: "writer-" + index + "\n", expectedRevision: revision })));
        const winners = answers.filter((answer) => answer.status === "completed");
        assert.ok(winners.length <= 1, "at most one writer may be told it wrote: " + JSON.stringify(answers.map((a) => a.status + "/" + (a.error?.code ?? ""))));
        for (const answer of answers) {
            if (answer.status === "completed")
                continue;
            assert.equal(answer.error?.code, "REVISION_CONFLICT", "a loser is told the revision changed: " + JSON.stringify(answer));
        }
        assert.equal(readFileSync(target, "utf8").startsWith("writer-"), true, "the winning content is what is on disk");
    }
    finally {
        rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    }
});

test("concurrent copies to one destination produce exactly one winner", { skip: !usable }, async () => {
    const root = workspace("copy");
    try {
        const sources = Array.from({ length: 4 }, (_, index) => {
            const file = join(root, "s" + index + ".txt");
            writeFileSync(file, "source-" + index + "\n");
            return file;
        });
        const destination = join(root, "dest.txt");
        const answers = await Promise.all(sources.map((source) => call(root, "copy",
            { path: source, to: destination, expectedRevision: sha(source) })));
        const winners = answers.filter((answer) => answer.status === "completed");
        assert.ok(winners.length <= 1, "no-clobber admits one copy: " + JSON.stringify(answers.map((a) => a.status + "/" + (a.error?.code ?? ""))));
        assert.equal(existsSync(destination), true, "the winning copy is on disk");
    }
    finally {
        rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    }
});
