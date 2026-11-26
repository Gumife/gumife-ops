import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { workerSettlement } from '../../lib/execution/settlement.js';
import { exchange } from '../../lib/execution/transport.js';

let passed = 0;
let failed = 0;
const check = async (name, fn) => {
    try { await fn(); passed += 1; console.log('ok ' + name); }
    catch (error) { failed += 1; console.log('FAIL ' + name + ' :: ' + error.message); }
};

const PATH = 'C:/Users/x/AppData/Local/Temp/dsh-subprocess-a1/dsh-subprocess-9-1-ff-stderr.log';

check('a spilled stderr points at the byte-complete copy', () => {
    const s = workerSettlement({ exitCode: 7, stderr: 'tail only', stderrLossy: true, stderrSpillPath: PATH }, false);
    assert.match(s.message, /Full stderr: C:\/Users\/x/);
    assert.match(s.message, /the complete stream/);
    assert.match(s.message, /tail only/);
});

check('a clipped stream with no spill keeps the window note alone', () => {
    const s = workerSettlement({ exitCode: 7, stderr: 'tail only', stderrLossy: true }, false);
    assert.match(s.message, /dropped this stream's leading bytes/);
    assert.doesNotMatch(s.message, /Full stderr:/);
});

check('an intact stream mentions neither path nor window', () => {
    const s = workerSettlement({ exitCode: 7, stderr: 'short', stderrLossy: false, stderrSpillPath: PATH }, false);
    assert.doesNotMatch(s.message, /Full stderr:/);
    assert.doesNotMatch(s.message, /dropped this stream/);
});

check('an empty spilled stderr still says it was empty and names the file', () => {
    const s = workerSettlement({ exitCode: 7, stderr: '', stderrLossy: true, stderrSpillPath: PATH }, false);
    assert.match(s.message, /Worker stderr was empty\./);
    assert.match(s.message, /Full stderr:/);
});

check('the timeout branch carries the path too', () => {
    const s = workerSettlement({ exitCode: 124, stderr: 'boom', stderrLossy: true, stderrSpillPath: PATH }, false);
    assert.equal(s.code, 'TIMEOUT');
    assert.match(s.message, /Full stderr:/);
});

const fake = (stdoutRead, stderrRead, exitCode = 1) => ({
    spawn: () => ({
        done: Promise.resolve({ exitCode, signal: undefined }),
        collected: { stdout: { readFrom: () => stdoutRead }, stderr: { readFrom: () => stderrRead } },
    }),
});

await check('transport carries spillPath onto the result', async () => {
    const result = await exchange(fake({ text: '', lossy: false }, { text: 'x', lossy: true, spillPath: PATH }), {});
    assert.equal(result.stderrSpillPath, PATH);
    assert.equal(result.stderrLossy, true);
});

await check('transport omits the key when nothing spilled', async () => {
    const result = await exchange(fake({ text: '', lossy: false }, { text: 'x', lossy: false }), {});
    assert.equal('stderrSpillPath' in result, false);
});

await check('a real overflowing collector produces a file longer than the window', async () => {
    const { OutputCollector } = await import(pathToFileURL('D:/Ruanjian/DeepSeek Harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-subprocess-local/lib/output.js').href);
    const dir = mkdtempSync(join(tmpdir(), 'dsh-ops-spill-test-'));
    try {
        const collector = new OutputCollector(1024, 'stderr', { maxBytes: 200000, dir, onFailure: () => {} });
        for (let i = 0; i < 40; i += 1) collector.push(Buffer.from('line-' + i + ' ' + 'x'.repeat(200) + '\n'));
        const read = collector.readFrom(0);
        assert.equal(read.lossy, true);
        assert.equal(typeof read.spillPath, 'string');
        const onDisk = readFileSync(read.spillPath, 'utf8');
        assert.ok(onDisk.length > read.text.length, 'spill file must hold more than the window');
        assert.match(onDisk, /line-0 /);
        const s = workerSettlement({ exitCode: 7, stderr: read.text, stderrLossy: read.lossy, stderrSpillPath: read.spillPath }, false);
        assert.ok(s.message.includes(read.spillPath));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exitCode = 1;
