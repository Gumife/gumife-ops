/**
 * A preview that is overtaken must not overwrite the newer one.
 *
 * `busy` is React state, so it reads false for both clicks inside one tick: two
 * previews can be in flight while the button looks disabled. The older response
 * then lands last and replaces the plan the operator is looking at. `refresh()`
 * already carried an epoch for exactly this reason; `preview()` and `execute()`
 * did not.
 *
 * The client half is bundled for the Host, which supplies `react` at runtime, so a
 * bare checkout has no React to render with. These cases skip with the install
 * command instead of failing on a missing package or passing without rendering.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const NEED = 'npm i --no-save --no-package-lock react react-dom jsdom';
const carriers = await (async () => {
    try {
        const { JSDOM } = await import('jsdom');
        const react = await import('react');
        const { createRoot } = await import('react-dom/client');
        return { JSDOM, React: react.default, act: react.act, createRoot };
    }
    catch {
        return undefined;
    }
})();
const skip = carriers ? false : `the client hook carrier needs react, react-dom and jsdom: ${NEED}`;

const deferred = () => {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
};

/** Renders the hook and keeps its latest return value, since state lives in React. */
async function mount(api) {
    const dom = new carriers.JSDOM('<!doctype html><html><body><div id="root"></div></body></html>');
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const { useRuntime } = await import('../../lib/client/runtime.js');
    let latest;
    function Probe() {
        latest = useRuntime(api);
        return null;
    }
    const root = carriers.createRoot(dom.window.document.getElementById('root'));
    await carriers.act(async () => { root.render(carriers.React.createElement(Probe, { api })); });
    return { latest: () => latest, unmount: () => carriers.act(async () => { root.unmount(); }) };
}

test('an older preview landing last does not replace the newer plan', { skip }, async () => {
    const calls = [];
    const api = {
        snapshot: async () => ({ ok: true, value: { residentWorker: 'auto' } }),
        plan: (action) => { const d = deferred(); calls.push({ action, d }); return d.promise; },
    };
    const probe = await mount(api);
    await carriers.act(async () => { void probe.latest().preview('first'); });
    await carriers.act(async () => { void probe.latest().preview('second'); });
    assert.equal(calls.length, 2, 'both previews are in flight');
    // The second click answers first; the first one answers late.
    await carriers.act(async () => { calls[1].d.resolve({ ok: true, value: { id: 'second', available: true } }); });
    await carriers.act(async () => { calls[0].d.resolve({ ok: true, value: { id: 'first', available: true } }); });
    assert.equal(probe.latest().plan?.id, 'second', 'the newer plan survives the late response');
    await probe.unmount();
});

test('a preview in flight does not discard a refresh that is already reading', { skip }, async () => {
    const reads = [];
    const api = {
        snapshot: () => { const d = deferred(); reads.push(d); return d.promise; },
        plan: async () => ({ ok: true, value: { id: 'planned', available: true } }),
    };
    const probe = await mount(api);
    assert.equal(reads.length, 1, 'the mount started one read');
    await carriers.act(async () => { void probe.latest().preview('act'); });
    assert.equal(probe.latest().plan?.id, 'planned');
    // The read that was already in flight is still the newest read; a preview must not
    // outrank it, or the snapshot silently stays stale until something else refreshes.
    await carriers.act(async () => { reads[0].resolve({ ok: true, value: { residentWorker: 'auto' } }); });
    assert.deepEqual(probe.latest().snapshot, { residentWorker: 'auto' }, 'the in-flight read still lands');
    await probe.unmount();
});

test('a stale preview does not clear the busy flag a newer one still owns', { skip }, async () => {
    const calls = [];
    const api = {
        snapshot: async () => ({ ok: true, value: {} }),
        plan: (action) => { const d = deferred(); calls.push({ action, d }); return d.promise; },
    };
    const probe = await mount(api);
    await carriers.act(async () => { void probe.latest().preview('first'); });
    await carriers.act(async () => { void probe.latest().preview('second'); });
    await carriers.act(async () => { calls[0].d.resolve({ ok: true, value: { id: 'first' } }); });
    assert.equal(probe.latest().busy, true, 'the second preview is still in flight');
    await carriers.act(async () => { calls[1].d.resolve({ ok: true, value: { id: 'second' } }); });
    assert.equal(probe.latest().busy, false);
    await probe.unmount();
});
