import { record } from './boundary.js';
import { traceSpawn } from './spawn-trace.js';
export async function exchange(subprocess, spec, started) {
    const launchedAt = Date.now();
    const handle = subprocess.spawn(spec);
    const spawnMs = Date.now() - launchedAt;
    started?.();
    const outcome = await handle.done;
    // spawnMs is the spawn call itself; waitMs is everything the process did afterwards.
    // Together they say whether a resident worker could actually buy anything.
    traceSpawn({ argv: Array.isArray(spec.argv) ? spec.argv[spec.argv.length - 1] : undefined, spawnMs, waitMs: Date.now() - launchedAt - spawnMs, exitCode: outcome.exitCode, signal: outcome.signal ?? null });
    const base = { exitCode: outcome.exitCode, interrupted: Boolean(spec.signal?.aborted || outcome.signal) };
    if (!handle.collected.stdout || !handle.collected.stderr)
        return { ...base, readers: false, lossy: false, stderr: '' };
    const stdout = handle.collected.stdout.readFrom(0), stderr = handle.collected.stderr.readFrom(0);
    // stdout.lossy means the worker's answer itself was clipped; stderr clip is a fact about
    // the diagnostic, not about the answer, so it travels on its own bit and never fails a call.
    // spillPath is present only when the collector overflowed and the full stream reached disk; it is the
    // byte-complete copy the window above can never be.
    const result = { ...base, readers: true, lossy: Boolean(stdout.lossy), stderrLossy: Boolean(stderr.lossy), stderr: stderr.text, ...(typeof stderr.spillPath === 'string' ? { stderrSpillPath: stderr.spillPath } : {}) };
    if (base.interrupted || stdout.lossy || outcome.exitCode !== 0)
        return result;
    let value;
    try {
        value = JSON.parse(stdout.text);
    }
    catch {
        return { ...result, invalid: 'json' };
    }
    return record(value) ? { ...result, value } : { ...result, invalid: 'shape' };
}
