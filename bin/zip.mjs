/**
 * A minimal zip writer.
 *
 * The release used to be packed by `git archive`, which reads HEAD. That works only while the
 * payload is committed, and the payload is 166 MB of other people's binaries that every clone
 * would then pay for. Packing what is on disk instead means owning the archive format: no
 * dependency is available here, and the platform tools are not trustworthy for names outside
 * ASCII (PowerShell 5.1 cannot bind ExtractToDirectory, and bsdtar failed on 42 Chinese
 * filenames in this very repository).
 *
 * Stored, not deflated: the archive is read by people once per release, the payload does not
 * compress usefully, and a stored stream cannot be wrong about its own decompression.
 * @module dsh-gumife-ops/bin/zip
 */
import { deflateRawSync, gzipSync, crc32 } from 'node:zlib';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Names outside ASCII are flagged UTF-8 (bit 11); without it Windows reads them as the OEM page. */
const UTF8_FLAG = 0x0800;
const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1;

function entry(name, data, { deflate }) {
    const raw = Buffer.from(name, 'utf8');
    const body = deflate ? deflateRawSync(data, { level: 9 }) : data;
    const method = deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc32(data) >>> 0, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(raw.length, 26);
    local.writeUInt16LE(0, 28);
    return { name: raw, body, data, method, local, offset: 0 };
}

function central(item) {
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(UTF8_FLAG, 8);
    head.writeUInt16LE(item.method, 10);
    head.writeUInt16LE(0, 12);
    head.writeUInt16LE(DOS_DATE, 14);
    head.writeUInt32LE(crc32(item.data) >>> 0, 16);
    head.writeUInt32LE(item.body.length, 20);
    head.writeUInt32LE(item.data.length, 24);
    head.writeUInt16LE(item.name.length, 28);
    head.writeUInt32LE(item.offset, 42);
    return head;
}

/**
 * Write a zip for a list of `{ name, data }` entries, in the order given.
 * @param entries - one entry per file; `name` is the path inside the archive, slash-separated.
 * @param out - destination file.
 * @param options - `{ deflate }`, off by default, see the module comment.
 * @returns the number of entries written.
 */
export function writeZip(entries, out, { deflate = false } = {}) {
    const items = entries.map(({ name, data }) => entry(name.split(path.sep).join('/'), data, { deflate }));
    const chunks = [];
    let offset = 0;
    for (const item of items) {
        item.offset = offset;
        chunks.push(item.local, item.name, item.body);
        offset += item.local.length + item.name.length + item.body.length;
    }
    const directory = [];
    let size = 0;
    for (const item of items) {
        const head = central(item);
        directory.push(head, item.name);
        size += head.length + item.name.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(items.length, 8);
    end.writeUInt16LE(items.length, 10);
    end.writeUInt32LE(size, 12);
    end.writeUInt32LE(offset, 16);
    writeFileSync(out, Buffer.concat([...chunks, ...directory, end]));
    return items.length;
}

/** Every file below `root`, as archive-relative names, honouring an optional predicate. */
export function collect(root, { include = () => true, exclude = () => false } = {}) {
    const found = [];
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            const rel = path.relative(root, full).split(path.sep).join('/');
            if (exclude(rel))
                continue;
            if (entry.isDirectory()) { walk(full); continue; }
            if (!entry.isFile() || !include(rel))
                continue;
            found.push({ name: rel, data: readFileSync(full) });
        }
    };
    walk(root);
    return found.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/**
 * Write the same entries as a gzipped tar, for the POSIX half of the release.
 *
 * Hand-rolled for the same reason as the zip: no dependency, and the platform tools mangle
 * names outside ASCII. Only the plain ustar header is used; a path longer than 100 bytes is a
 * bug here, not something to split across the prefix field silently.
 * @param entries - one entry per file.
 * @param out - destination file.
 * @returns the number of entries written.
 */
export function writeTarGz(entries, out) {
    const blocks = [];
    for (const { name, data } of entries) {
        const raw = Buffer.from(name.split(path.sep).join('/'), 'utf8');
        if (raw.length > 100)
            throw new Error('tar entry name exceeds 100 bytes: ' + name);
        const head = Buffer.alloc(512);
        raw.copy(head, 0);
        head.write('0000644\u0000', 100, 'utf8');
        head.write('0000000\u0000', 108, 'utf8');
        head.write('0000000\u0000', 116, 'utf8');
        head.write(data.length.toString(8).padStart(11, '0') + '\u0000', 124, 'utf8');
        head.write('00000000000\u0000', 136, 'utf8');
        head.write('        ', 148, 'utf8');
        head.write('0', 156, 'utf8');
        head.write('ustar\u000000', 257, 'utf8');
        let sum = 0;
        for (const byte of head) sum += byte;
        head.write(sum.toString(8).padStart(6, '0') + '\u0000 ', 148, 'utf8');
        blocks.push(head, data);
        const pad = (512 - (data.length % 512)) % 512;
        if (pad > 0) blocks.push(Buffer.alloc(pad));
    }
    blocks.push(Buffer.alloc(1024));
    writeFileSync(out, gzipSync(Buffer.concat(blocks), { level: 9 }));
    return entries.length;
}

export { statSync };