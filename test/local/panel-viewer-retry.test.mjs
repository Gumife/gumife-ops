// A transient read failure must not poison the staged viewer for the life of the process.
import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPanelCollector } from '../../lib/panel/collect.js';
import { PANEL_DEFAULTS } from '../../lib/panel/config.js';

function fixture() {
    const root = mkdtempSync(path.join(os.tmpdir(), 'panel-viewer-retry-'));
    let failNext = true;
    const io = {
        // collect.js reads text through `readFile(file, 'utf8')`, so the seam has to be here.
        readFile: async (file, encoding) => {
            if (failNext && String(file).endsWith('panel.html')) {
                failNext = false;
                const error = new Error('EACCES: permission denied');
                error.code = 'EACCES';
                throw error;
            }
            return fsp.readFile(file, encoding);
        },
        mkdir: (dir, options) => fsp.mkdir(dir, options),
        appendFile: (file, data) => fsp.appendFile(file, data),
        writeFile: (file, data) => fsp.writeFile(file, data),
        rename: (from, to) => fsp.rename(from, to),
        stat: (file) => fsp.stat(file),
        rm: (file, options) => fsp.rm(file, options),
    };
    const notes = [];
    const collector = createPanelCollector({
        config: PANEL_DEFAULTS, io, env: { DSH_HOME: path.join(root, 'home') },
        report: (message) => notes.push(message), meta: {},
    });
    return { root, collector, notes, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('one refused read of the viewer does not stop the next fold from writing it', async () => {
    const box = fixture();
    const session = { id: 'sess-viewer-retry', header: { cwd: box.root } };
    box.collector.observe(session, { type: 'turn/start' });
    await box.collector.merge('sess-viewer-retry');
    assert.equal(box.notes.length, 1, 'the first fold reports the refused read');

    box.collector.observe(session, { type: 'turn/end' });
    await box.collector.merge('sess-viewer-retry');

    const html = path.join(box.collector.pathsFor('sess-viewer-retry').dir, 'panel.html');
    assert.equal(await fsp.stat(html).then(() => true, () => false), true,
        'the second fold reads again and writes the viewer');
    assert.equal(box.notes.length, 1, 'the recovered fold adds no new failure');
    box.cleanup();
});
