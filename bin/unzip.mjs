/**
 * Minimal zip extractor for the release gate.
 *
 * The gate has to open the archive it just built, and on a GitHub runner every
 * packaged tool refused it: PowerShell 5.1 cannot bind the three-argument
 * ExtractToDirectory overload that -Force needs, and the bsdtar bundled with
 * Windows aborts on the non-ASCII file names this repository legitimately has.
 * Reading the format directly is short, dependency-free, and identical on every
 * platform, so the gate stops depending on which unpacker a runner happens to
 * ship.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { inflateRawSync } from 'node:zlib'

const EOCD = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50

function endOfCentralDirectory(buffer) {
    // The record sits in the last 22 bytes plus an optional comment of up to 64 KiB.
    const floor = Math.max(0, buffer.length - 22 - 65535)
    for (let at = buffer.length - 22; at >= floor; at -= 1) {
        if (buffer.readUInt32LE(at) === EOCD) return at
    }
    throw new Error('not a zip: no end-of-central-directory record')
}

/**
 * Every entry in a zip, with the offset its data can be read from.
 * @param zipPath - the archive to read.
 * @returns the file buffer and one record per entry.
 */
export function listZipEntries(zipPath) {
    const buffer = readFileSync(zipPath)
    const eocd = endOfCentralDirectory(buffer)
    const total = buffer.readUInt16LE(eocd + 10)
    let at = buffer.readUInt32LE(eocd + 16)
    const entries = []
    for (let index = 0; index < total; index += 1) {
        if (buffer.readUInt32LE(at) !== CENTRAL)
            throw new Error('not a zip: bad central directory entry ' + index)
        entries.push({
            name: buffer.toString('utf8', at + 46, at + 46 + buffer.readUInt16LE(at + 28)),
            method: buffer.readUInt16LE(at + 10),
            compressedSize: buffer.readUInt32LE(at + 20),
            local: buffer.readUInt32LE(at + 42),
        })
        at += 46 + buffer.readUInt16LE(at + 28) + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32)
    }
    return { buffer, entries }
}

function entryBytes(buffer, entry) {
    if (buffer.readUInt32LE(entry.local) !== LOCAL)
        throw new Error('not a zip: bad local header for ' + entry.name)
    const start = entry.local + 30 + buffer.readUInt16LE(entry.local + 26) + buffer.readUInt16LE(entry.local + 28)
    const raw = buffer.subarray(start, start + entry.compressedSize)
    if (entry.method === 0) return raw
    if (entry.method === 8) return inflateRawSync(raw)
    throw new Error('unsupported compression method ' + entry.method + ' for ' + entry.name)
}

/**
 * Unpack a zip into a directory, keeping the names it carries.
 * @param zipPath - the archive to unpack.
 * @param destination - the directory to unpack into; created as needed.
 * @returns the entry names that were written.
 */
export function extractZip(zipPath, destination) {
    const { buffer, entries } = listZipEntries(zipPath)
    const written = []
    for (const entry of entries) {
        if (entry.name.split('/').includes('..'))
            throw new Error('refusing an entry outside the destination: ' + entry.name)
        const target = join(destination, entry.name)
        if (entry.name.endsWith('/')) {
            mkdirSync(target, { recursive: true })
            continue
        }
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, entryBytes(buffer, entry))
        written.push(entry.name)
    }
    return written
}