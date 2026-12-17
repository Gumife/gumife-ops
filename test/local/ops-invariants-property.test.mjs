import './_isolate-state.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
    degraded, healthSnapshot, recordFallback, recordFrame, recordPool, resetHealth,
} from '../../lib/execution/resident-health.js';
import { capabilityVerdict, readCapability, writeCapability } from '../../lib/execution/capability-cache.js';
import { splitByBaseline } from '../../bin/check-client.mjs';

/** Deterministic PRNG: a failing case must be reproducible from the seed alone. */
function rng(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let x = state;
        x = Math.imul(x ^ (x >>> 15), x | 1);
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
}

const CHANNELS = ['file', 'bash'];
const REASONS = ['busy', 'capability-off', 'probe-failed', 'restart-limit', 'frame-error', 'config-off'];
const COUNTERS = ['instances', 'peak', 'busy', 'spawns', 'deaths', 'timeouts', 'aborts', 'restarts'];

/** One random operation against the health module. */
function step(random) {
    const channel = CHANNELS[Math.floor(random() * CHANNELS.length)];
    const roll = random();
    if (roll < 0.45) {
        recordFrame(channel);
        return 'frame';
    }
    if (roll < 0.7) {
        recordFallback(channel, REASONS[Math.floor(random() * REASONS.length)]);
        return 'fallback';
    }
    const counters = {};
    for (const name of COUNTERS) {
        if (random() < 0.6)
            counters[name] = Math.floor(random() * 5);
    }
    recordPool(channel, counters);
    return 'pool';
}

test('counters never go backwards, whatever the order of calls', () => {
    for (let seed = 1; seed <= 60; seed += 1) {
        resetHealth();
        const random = rng(seed);
        let frames = { file: 0, bash: 0 };
        let fallbacks = { file: 0, bash: 0 };
        for (let turn = 0; turn < 40; turn += 1) {
            step(random);
            const snapshot = healthSnapshot().channels;
            for (const channel of CHANNELS) {
                const state = snapshot[channel] ?? { frames: 0, fallbacks: 0 };
                assert.ok(state.frames >= frames[channel], 'seed ' + seed + ': ' + channel + ' frames went backwards');
                assert.ok(state.fallbacks >= fallbacks[channel], 'seed ' + seed + ': ' + channel + ' fallbacks went backwards');
                frames[channel] = state.frames;
                fallbacks[channel] = state.fallbacks;
            }
        }
        resetHealth();
    }
});

test('every fallback is counted once, in the total and in its reason', () => {
    resetHealth();
    const random = rng(7);
    for (let turn = 0; turn < 200; turn += 1)
        step(random);
    for (const [channel, state] of Object.entries(healthSnapshot().channels)) {
        const sum = Object.values(state.reasons).reduce((total, count) => total + count, 0);
        assert.equal(sum, state.fallbacks, channel + ': reasons sum to fallbacks');
        if (state.fallbacks > 0) {
            assert.ok(state.lastReason !== undefined && state.lastAt !== undefined, channel + ': the last reason is recorded');
            assert.ok(Object.hasOwn(state.reasons, state.lastReason), channel + ': the last reason is one of the counted ones');
        }
    }
    resetHealth();
});

test('the pool peak is never below the current width, and never below any width seen', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
        resetHealth();
        const random = rng(seed);
        let widest = 0;
        for (let turn = 0; turn < 30; turn += 1) {
            const width = Math.floor(random() * 4);
            widest = Math.max(widest, width);
            recordPool('bash', { instances: width, peak: widest });
            const state = healthSnapshot().channels.bash;
            assert.ok(state.peak >= state.instances, 'seed ' + seed + ': peak below instances');
            assert.ok(state.peak >= widest, 'seed ' + seed + ': peak dropped below a width already seen');
        }
        resetHealth();
    }
});

test('degraded() names a reason exactly while the channel is on the slow path', () => {
    resetHealth();
    const random = rng(11);
    for (let turn = 0; turn < 120; turn += 1) {
        step(random);
        for (const channel of CHANNELS) {
            const state = healthSnapshot().channels[channel];
            const reason = degraded(channel);
            if (state === undefined) {
                assert.equal(reason, undefined, 'no state means no reason');
                continue;
            }
            if (state.path === 'one-shot')
                assert.equal(reason, state.lastReason, channel + ': slow path names its reason');
            else
                assert.equal(reason, undefined, channel + ': fast path or unused has no reason');
        }
    }
    resetHealth();
});

test('a reason is always a non-empty machine code, never the string "undefined"', () => {
    resetHealth();
    const random = rng(13);
    for (let turn = 0; turn < 120; turn += 1)
        step(random);
    recordFallback('bash', undefined);
    recordFallback('bash', '');
    const state = healthSnapshot().channels.bash;
    for (const key of Object.keys(state.reasons))
        assert.ok(key !== 'undefined' && key !== '', 'reason key ' + JSON.stringify(key) + ' is not a code');
    resetHealth();
});

test('a recorded capability round-trips, including "never asked" for one channel', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-cap-'));
    try {
        const file = join(dir, 'capabilities.json');
        const env = { DSH_OPS_CAPABILITY_CACHE: file };
        const shapes = [
            { serve: true, bash: true },
            { serve: true, bash: false },
            { serve: true },
            { serve: false, bash: true },
        ];
        shapes.forEach((shape, index) => {
            const fingerprint = 'f'.repeat(63) + index;
            writeCapability({ binary: 'x', fingerprint, serve: shape.serve, bash: shape.bash, env });
            const back = readCapability({ binary: 'x', fingerprint, env });
            assert.equal(back.serve, shape.serve, 'serve survives for shape ' + index);
            assert.equal(back.bash, shape.bash, 'bash stays three-valued for shape ' + index);
            assert.equal(capabilityVerdict(back, 'bash'), shape.bash === undefined ? 'unknown' : shape.bash ? 'hit' : 'miss');
        });
        rmSync(dir, { recursive: true, force: true });
    }
    catch (error) {
        rmSync(dir, { recursive: true, force: true });
        throw error;
    }
});

test('the next bigger cache keeps at most eight entries and still answers the newest', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-cap8-'));
    try {
        const file = join(dir, 'capabilities.json');
        const env = { DSH_OPS_CAPABILITY_CACHE: file };
        for (let index = 0; index < 12; index += 1) {
            const fingerprint = 'e'.repeat(63) + String.fromCharCode(97 + index);
            writeCapability({ binary: 'x', fingerprint, serve: true, bash: index % 2 === 0, env });
        }
        const stored = JSON.parse(readFileSync(file, 'utf8'));
        assert.ok(Object.keys(stored).length <= 8, 'the cache is bounded');
        const newest = readCapability({ binary: 'x', fingerprint: 'e'.repeat(63) + 'l', env });
        assert.equal(newest.serve, true, 'the newest answer survives the cap');
        const oldest = readCapability({ binary: 'x', fingerprint: 'e'.repeat(63) + 'a', env });
        assert.equal(oldest, undefined, 'the entry that fell out of the window is gone');
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('what was just written can be read back, even when the clock stands still', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-capclock-'));
    const RealDate = Date;
    try {
        const file = join(dir, 'capabilities.json');
        const env = { DSH_OPS_CAPABILITY_CACHE: file };
        // Ten writes, one frozen millisecond: retention may not depend on the clock advancing.
        // Both the clock reading and the Date constructor are frozen, because `new Date()` reads
        // the system clock directly instead of calling Date.now.
        const frozen = 1_700_000_000_000;
        class FrozenDate extends RealDate {
            constructor(...args) {
                if (args.length === 0)
                    super(frozen);
                else
                    super(...args);
            }
            static now() { return frozen; }
        }
        globalThis.Date = FrozenDate;
        for (let index = 0; index < 10; index += 1) {
            writeCapability({ binary: 'x', fingerprint: 'c' + index, serve: true, bash: index % 2 === 0, env });
            const back = readCapability({ binary: 'x', fingerprint: 'c' + index, env });
            assert.ok(back !== undefined, 'write ' + index + ' is readable immediately');
            assert.equal(back.bash, index % 2 === 0, 'write ' + index + ' keeps its own answer');
        }
        const stored = JSON.parse(readFileSync(file, 'utf8'));
        assert.ok(Object.keys(stored).length <= 8, 'the cache stays bounded');
    }
    finally {
        globalThis.Date = RealDate;
        rmSync(dir, { recursive: true, force: true });
    }
});

test('every difference is either pinned or new, and nothing is both', () => {
    const random = rng(17);
    const kinds = ['unmapped-import', 'missing-export', 'wrong-target', 'dangling-import'];
    const files = ['a.js', 'b.js', 'c.js', 'd.js'];
    for (let seed = 1; seed <= 40; seed += 1) {
        const problems = [];
        const count = Math.floor(random() * 8);
        for (let index = 0; index < count; index += 1) {
            problems.push({
                key: files[Math.floor(random() * files.length)],
                kind: kinds[Math.floor(random() * kinds.length)],
                specifier: random() < 0.5 ? '../local/profile.js' : undefined,
            });
        }
        const pinned = problems.filter(() => random() < 0.4).map((problem) => ({ key: problem.key, kind: problem.kind }));
        const split = splitByBaseline(problems, { differences: pinned });
        assert.equal(split.known.length + split.unknown.length, problems.length, 'nothing is dropped');
        for (const problem of split.known)
            assert.ok(!split.unknown.includes(problem), 'a difference is not in both halves');
        assert.ok(split.stale.length <= pinned.length, 'stale entries come from the baseline');
    }
});

test('an empty baseline pins nothing, so every difference is new', () => {
    const problems = [{ key: 'a.js', kind: 'unmapped-import' }, { key: 'b.js', kind: 'wrong-target' }];
    const split = splitByBaseline(problems, { differences: [] });
    assert.deepEqual(split, { known: [], unknown: problems, stale: [] });
    const noFile = splitByBaseline(problems, null);
    assert.deepEqual(noFile, { known: [], unknown: problems, stale: [] });
});
