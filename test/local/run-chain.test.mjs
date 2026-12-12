/** A refusal from one fast path must hand over to the next instead of ending at the host spawn. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { chainRuns } from '../../lib/shells/run-chain.js';

test('the first runner that answers wins', async () => {
    const chain = chainRuns(
        async () => ({ unsupported: true, reason: "parent-broken" }),
        async () => ({ exitCode: 0, stdout: { text: "from-worker" } }),
        async () => { throw new Error("must not be reached"); },
    );
    const answer = await chain({ argv: [] });
    assert.equal(answer.stdout.text, "from-worker");
});

test('every refusal surfaces the last reason', async () => {
    const chain = chainRuns(
        async () => ({ unsupported: true, reason: "parent-died" }),
        async () => ({ unsupported: true, reason: "busy" }),
    );
    const answer = await chain({ argv: [] });
    assert.equal(answer.unsupported, true);
    assert.equal(answer.reason, "busy");
});

test('a missing runner is skipped, and no runner means no chain', async () => {
    assert.equal(chainRuns(undefined, undefined), undefined);
    const chain = chainRuns(undefined, async () => ({ exitCode: 0 }));
    assert.equal((await chain({})).exitCode, 0);
});
