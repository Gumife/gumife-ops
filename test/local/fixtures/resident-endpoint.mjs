// Deterministic NDJSON endpoint for lib/execution/resident.js tests.
import { createInterface } from 'node:readline';

const lines = createInterface({ input: process.stdin });
let served = 0;

lines.on('line', (line) => {
    if (line.trim() === '')
        return;
    let frame;
    try {
        frame = JSON.parse(line);
    }
    catch {
        process.stdout.write('not-json\n');
        return;
    }
    served += 1;
    if (frame.op === 'die') {
        process.exit(7);
        return;
    }
    if (frame.op === 'slow') {
        setTimeout(() => {
            process.stdout.write(JSON.stringify({ status: 'completed', served }) + '\n');
        }, frame.ms ?? 500);
        return;
    }
    if (frame.op === 'garbage') {
        process.stdout.write('this is not json\n');
        return;
    }
    process.stdout.write(JSON.stringify({ status: 'completed', served, echo: frame.payload ?? null }) + '\n');
});

lines.on('close', () => process.exit(0));

