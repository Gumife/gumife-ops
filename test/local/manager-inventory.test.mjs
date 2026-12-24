import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const { managedBashInventory } = await import('../../lib/shells/manager.js');
function home() {
    const root = mkdtempSync(path.join(os.tmpdir(), 'mgr-inv-'));
    const store = path.join(root, 'dsh-ops', 'shells', 'bash');
    mkdirSync(store, { recursive: true });
    return { root, store, env: { DSH_HOME: root }, done: () => rmSync(root, { recursive: true, force: true }) };
}
test('a stray file beside the version directories is skipped, not fatal', () => {
    const box = home();
    writeFileSync(path.join(box.store, 'stray.txt'), 'x');
    mkdirSync(path.join(box.store, '1.5.0'));
    const inventory = managedBashInventory({ env: box.env });
    assert.deepEqual(inventory.map(entry => entry.version), ['1.5.0']);
    box.done();
});
test('a symlinked entry still refuses to be walked', () => {
    const box = home();
    const target = path.join(box.root, 'elsewhere');
    mkdirSync(target);
    symlinkSync(target, path.join(box.store, 'linked'), 'junction');
    assert.throws(() => managedBashInventory({ env: box.env }), /must not traverse links/u);
    box.done();
});
