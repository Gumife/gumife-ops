/** Report or fetch the pinned Niubash distribution; never edits a profile or ambient PATH. */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { PACKAGE_ROOT } from '../paths.js';
import { NIUBASH_PACKAGE_PATH } from './niubash-payload.js';
import { ensureNiubashPayload, provisionedNiubashRoot } from '../shells/niubash-fetch.js';

/** One command: `status` says where the payload would come from, `fetch` installs it. */
export async function commandNiubash(options = {}) {
    const action = options.action ?? 'status';
    const env = options.env ?? process.env;
    const provisioned = provisionedNiubashRoot(env);
    const bundled = path.join(PACKAGE_ROOT, NIUBASH_PACKAGE_PATH);
    const present = existsSync(path.join(provisioned, 'niu.exe'));
    if (action === 'status') {
        const report = {
            provisioned,
            provisionedPresent: present,
            bundled,
            bundledPresent: existsSync(path.join(bundled, 'niu.exe')),
            fetch: 'dsh-ops niubash fetch',
        };
        if (options.json === true)
            console.log(JSON.stringify(report, null, 2));
        else {
            console.log('Niubash payload');
            console.log('  provisioned: ' + provisioned + (present ? ' (present)' : ' (absent)'));
            console.log('  bundled:     ' + bundled + (report.bundledPresent ? ' (present)' : ' (absent)'));
            console.log('  fetch:       ' + report.fetch);
        }
        return 0;
    }
    if (action !== 'fetch') {
        console.error('dsh-ops niubash: expected status or fetch; usage: dsh-ops niubash [status|fetch] [--json]');
        return 2;
    }
    const result = await ensureNiubashPayload({ bundleRoot: PACKAGE_ROOT, env, fetchImpl: options.fetchImpl });
    if (result.ok !== true) {
        console.error('dsh-ops niubash: ' + result.error);
        return 1;
    }
    if (options.json === true)
        console.log(JSON.stringify(result, null, 2));
    else
        console.log('Niubash payload ' + (result.reused === true ? 'already present' : 'installed') + ': ' + result.root);
    return 0;
}