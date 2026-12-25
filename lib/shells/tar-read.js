/** Minimal tar reader: only what the payload archives need. */
import { gunzipSync } from 'node:zlib';

const BLOCK = 512;
const str = (b, o, n) => b.toString('utf8', o, o + n).replace(/\0.*$/s, '').trim();
const num = (b, o, n) => parseInt(str(b, o, n) || '0', 8);

/** Parse a tar.gz into entries. Hardlinks are kept as hardlinks. */
export function readTarGz(bytes, { prefix = '' } = {}) {
    const tar = gunzipSync(bytes);
    const out = [];
    let at = 0, longName = '';
    while (at + BLOCK <= tar.length) {
        const header = tar.subarray(at, at + BLOCK);
        if (header.every((byte) => byte === 0)) break;
        const name = longName || str(header, 0, 100);
        longName = '';
        const size = num(header, 124, 12);
        const type = String.fromCharCode(header[156] || 48);
        const link = str(header, 157, 100);
        const mode = num(header, 100, 8) || 0o644;
        const body = tar.subarray(at + BLOCK, at + BLOCK + size);
        at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
        if (type === 'L') { longName = str(body, 0, body.length); continue; }
        const path = prefix + name;
        if (path.includes('..') || path.startsWith('/')) throw new Error('unsafe path in archive: ' + path);
        if (type === '5') out.push({ kind: 'dir', path, mode });
        else if (type === '1') out.push({ kind: 'link', path, target: prefix + link, mode });
        else if (type === '2') out.push({ kind: 'symlink', path, target: link, mode });
        else if (type === '0' || type === ' ') out.push({ kind: 'file', path, mode, body: Buffer.from(body) });
    }
    return out;
}