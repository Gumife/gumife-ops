/** Measure what a cold worker start costs here, so a claim about it can be reproduced. */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const RUNS = Number(process.argv[2] ?? 15);
const worker = path.resolve(import.meta.dirname, '..', 'runtime', 'win32-x64', 'dsh-ops-worker.exe');

if (!existsSync(worker)) {
    console.error('no worker at ' + worker + '; this script measures the packaged Windows payload only');
    process.exit(2);
}

/**
 * What this measures: start the worker with an empty stdin, time until the process exits.
 * It is the cost of the process itself. A frame that waits for a pooled instance to be ready
 * costs more, and that number belongs to the pool, not to this script.
 */
const times = [];
for (let index = 0; index < RUNS; index += 1) {
    const started = process.hrtime.bigint();
    const result = spawnSync(worker, [], { input: '', timeout: 20_000 });
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    if (result.status !== 0) {
        console.error('run ' + index + ' exited ' + result.status + (result.error ? ' ' + result.error.code : ''));
        process.exit(1);
    }
    times.push(ms);
}

const sorted = [...times].sort((a, b) => a - b);
const median = sorted[Math.floor(sorted.length / 2)];
console.log('runs   ' + RUNS + ' (first run pays the cold start)');
console.log('min    ' + sorted[0].toFixed(1) + ' ms');
console.log('median ' + median.toFixed(1) + ' ms');
console.log('max    ' + sorted[sorted.length - 1].toFixed(1) + ' ms');
