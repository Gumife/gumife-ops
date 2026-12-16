// A trace line is written to disk, so every shape a credential takes has to be masked - not just
// the NAME=value one the first version handled. Each case stays under the 120-character cap so the
// assertion is about masking, not about truncation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPersistentBash } from '../../lib/shells/persistent-bash.js';

function answeringHandle() {
    const stdout = new EventEmitter();
    return {
        pid: 9,
        stdin: { write() { setTimeout(() => stdout.emit('data', '\u0001' + '0' + '\u0002'), 1); } },
        stdout,
        stderr: new EventEmitter(),
        done: new Promise(() => { }),
        kill() { },
    };
}

test('every credential shape in a command is masked before it reaches the trace', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ops-trace-mask-'));
    const home = join(root, 'home');
    const state = join(home, 'dsh-ops');
    mkdirSync(state, { recursive: true });
    const binary = join(root, 'niu.exe');
    writeFileSync(binary, 'payload');
    writeFileSync(join(state, 'spawn-trace.on'), '');
    const previous = process.env.DSH_HOME;
    process.env.DSH_HOME = home;
    delete process.env.DSH_OPS_SPAWN_TRACE_MARKER;
    delete process.env.DSH_OPS_SPAWN_TRACE_FILE;
    const trace = join(state, 'spawn-trace.jsonl');
    const bash = createPersistentBash({ binary, spawn: () => answeringHandle(), tempRoot: root });
    const run = (command) => bash.run({ argv: [binary, '-c', command], cwd: root, env: {}, timeoutMs: 2000 });
    try {
        await run('PASSWORD={{PASSWORD_hj2k9l1x}} psql app');
        await run('psql postgres://admin:s3cret@db.local/app');
        await run('curl -H "Authorization: Bearer eyJabc.def" https://x/y');
        await run('curl --token tkn_live_123 https://x/y');
        const head = (line) => JSON.parse(line).head;
        const heads = readFileSync(trace, 'utf8').trim().split(/\n/u).map(head);
        assert.equal(heads.length, 4, JSON.stringify(heads));
        assert.equal(heads.join(' ').includes('hunter2'), false, 'the assignment value survived');
        assert.equal(heads.join(' ').includes('s3cret'), false, 'the URL password survived');
        assert.equal(heads.join(' ').includes('eyJabc.def'), false, 'the bearer token survived');
        assert.equal(heads.join(' ').includes('tkn_live_123'), false, 'the flag value survived');
        assert.equal(heads[0], 'PASSWORD=<masked> psql app');
        assert.equal(heads[1], 'psql postgres://<masked>@db.local/app');
        assert.equal(heads[2], 'curl -H "Authorization: <masked>" https://x/y');
        assert.equal(heads[3], 'curl --token <masked> https://x/y');
    }
    finally {
        bash.close();
        process.env.DSH_HOME = previous ?? '';
        rmSync(root, { recursive: true, force: true });
    }
});
test('a long command is cut between characters, never inside one', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ops-trace-cut-'));
    const home = join(root, 'home');
    const state = join(home, 'dsh-ops');
    mkdirSync(state, { recursive: true });
    const binary = join(root, 'niu.exe');
    writeFileSync(binary, 'payload');
    writeFileSync(join(state, 'spawn-trace.on'), '');
    const previous = process.env.DSH_HOME;
    process.env.DSH_HOME = home;
    delete process.env.DSH_OPS_SPAWN_TRACE_MARKER;
    delete process.env.DSH_OPS_SPAWN_TRACE_FILE;
    const trace = join(state, 'spawn-trace.jsonl');
    const bash = createPersistentBash({ binary, spawn: () => answeringHandle(), tempRoot: root });
    try {
        // 119 ASCII units put the cut between the halves of the first emoji.
        await bash.run({ argv: [binary, '-c', 'echo ' + 'a'.repeat(114) + '😀😀'], cwd: root, env: {}, timeoutMs: 2000 });
        const line = readFileSync(trace, 'utf8').trim();
        assert.doesNotMatch(line, /\\ud[89ab]/iu, 'a lone surrogate reached the file: ' + line.slice(-40));
        const head = JSON.parse(line).head;
        assert.equal(head.endsWith('…'), true, 'the head is still marked as cut');
        assert.equal(head.includes('\uFFFD'), false, "the cut produced a replacement character");
    }
    finally {
        bash.close();
        process.env.DSH_HOME = previous ?? '';
        rmSync(root, { recursive: true, force: true });
    }
});
