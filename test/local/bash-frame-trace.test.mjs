// A frame that answers exit 1 with no output looks exactly like a command that failed by itself,
// so the 2026-12-16 outage left every health surface green. This trace is what would make the
// next one identifiable; these cases pin what it records and that it stays off by default.
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPersistentBash } from '../../lib/shells/persistent-bash.js';

/** A parent that answers every frame with the module end marker and no output. */
function answeringHandle() {
    const stdout = new EventEmitter();
    return {
        pid: 7,
        stdin: { write() { setTimeout(() => stdout.emit('data', '\u0001' + '0' + '\u0002'), 1); } },
        stdout,
        stderr: new EventEmitter(),
        done: new Promise(() => { }),
        kill() { },
    };
}

test('nothing is recorded until tracing is asked for, and then one line per frame', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ops-frame-trace-'));
    const home = join(root, 'home');
    const state = join(home, 'dsh-ops');
    mkdirSync(state, { recursive: true });
    const binary = join(root, 'niu.exe');
    writeFileSync(binary, 'payload');
    const previous = { home: process.env.DSH_HOME, trace: process.env.DSH_OPS_SPAWN_TRACE, marker: process.env.DSH_OPS_SPAWN_TRACE_MARKER, file: process.env.DSH_OPS_SPAWN_TRACE_FILE };
    process.env.DSH_HOME = home;
    delete process.env.DSH_OPS_SPAWN_TRACE;
    delete process.env.DSH_OPS_SPAWN_TRACE_MARKER;
    delete process.env.DSH_OPS_SPAWN_TRACE_FILE;
    const trace = join(state, 'spawn-trace.jsonl');
    const bash = createPersistentBash({ binary, spawn: () => answeringHandle(), tempRoot: root });
    try {
        await bash.run({ argv: [binary, '-c', 'echo plain'], cwd: root, env: {}, timeoutMs: 2000 });
        assert.equal(existsSync(trace), false, 'tracing must be off unless asked for');
        writeFileSync(join(state, 'spawn-trace.on'), '');
        const command = 'API_TOKEN=abc123 curl -H "Authorization: bearer xyz"';
        await bash.run({ argv: [binary, '-c', command], cwd: root, env: {}, timeoutMs: 2000 });
        const lines = readFileSync(trace, 'utf8').trim().split(/\n/u);
        assert.equal(lines.length, 1, 'one settled frame, one line');
        const record = JSON.parse(lines[0]);
        assert.equal(record.kind, 'bash-frame');
        assert.equal(record.channel, 'bash');
        assert.equal(record.exit, 0);
        assert.equal(record.argv0, binary);
        assert.equal(record.chars, command.length);
        assert.equal(typeof record.ms, "number");
        assert.equal(record.outBytes, 0);
        assert.match(record.head, /API_TOKEN=<masked>/u, 'a credential assignment is masked');
        assert.doesNotMatch(record.head, /abc123/u, 'the masked value must not survive anywhere in the line');
        assert.match(record.head, /curl -H/u, 'the rest of the command stays readable');
        // A quoted value may contain spaces, so it cannot be masked by a `\S+` word: the tail
        // past the first space used to reach the file while the assertion above still passed.
        const quoted = 'deploy PASSWORD="correct horse battery" --api-key "second value"';
        await bash.run({ argv: [binary, '-c', quoted], cwd: root, env: {}, timeoutMs: 2000 });
        const second = JSON.parse(readFileSync(trace, 'utf8').trim().split(/\n/u)[1]);
        assert.equal(second.head.includes('horse'), false, 'a quoted assignment keeps no tail past its first word');
        assert.equal(second.head.includes('second'), false, 'a quoted flag value keeps no tail either');
        assert.match(second.head, /deploy PASSWORD=<masked>/u, 'the name survives so the line still identifies itself');
    }
    finally {
        bash.close();
        process.env.DSH_HOME = previous.home ?? '';
        if (previous.trace === undefined) delete process.env.DSH_OPS_SPAWN_TRACE; else process.env.DSH_OPS_SPAWN_TRACE = previous.trace;
        if (previous.marker === undefined) delete process.env.DSH_OPS_SPAWN_TRACE_MARKER; else process.env.DSH_OPS_SPAWN_TRACE_MARKER = previous.marker;
        if (previous.file === undefined) delete process.env.DSH_OPS_SPAWN_TRACE_FILE; else process.env.DSH_OPS_SPAWN_TRACE_FILE = previous.file;
        rmSync(root, { recursive: true, force: true });
    }
});
