/**
 * Copyright 2026 Arm Limited
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// generated with AI
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const maxBytes = 8 * 1024 * 1024;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (condition, message) => { if (!condition) throw new Error(message); };

/** Decode only the one pinned archive entry; never extract paths supplied by the ZIP. */
export function unpackRelease(zip, provenance) {
    check(sha256(zip) === provenance.release.sha256, 'Timeline UI release ZIP SHA-256 mismatch.');
    let end = zip.length - 22;
    while (end >= Math.max(0, zip.length - 65557) && zip.readUInt32LE(end) !== 0x06054b50) end--;
    check(end >= 0 && zip.readUInt16LE(end + 10) === 1, 'Expected one package in the release ZIP.');
    const central = zip.readUInt32LE(end + 16);
    check(zip.readUInt32LE(central) === 0x02014b50, 'Invalid release ZIP directory.');
    const nameLength = zip.readUInt16LE(central + 28);
    const name = zip.subarray(central + 46, central + 46 + nameLength).toString('utf8');
    check(name === `${provenance.package}-${provenance.version}.tgz`, 'Unexpected package in release ZIP.');
    check(!(zip.readUInt16LE(central + 8) & 1), 'Encrypted release ZIP is unsupported.');
    const method = zip.readUInt16LE(central + 10);
    const compressed = zip.readUInt32LE(central + 20), size = zip.readUInt32LE(central + 24);
    const local = zip.readUInt32LE(central + 42);
    check(size <= maxBytes && zip.readUInt32LE(local) === 0x04034b50, 'Invalid release ZIP entry.');
    const offset = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    check(offset + compressed <= central, 'Truncated release ZIP entry.');
    const payload = zip.subarray(offset, offset + compressed);
    check(method === 0 || method === 8, 'Unsupported release ZIP compression.');
    const archive = method === 8 ? inflateRawSync(payload, { maxOutputLength: maxBytes }) : payload;
    check(archive.length === size && sha256(archive) === provenance.sha256, 'Timeline UI package SHA-256 mismatch.');
    return archive;
}

export async function downloadRelease(release) {
    const response = await fetch(release.url, { credentials: 'omit', signal: AbortSignal.timeout(60000) });
    if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Timeline UI download failed (HTTP ${response.status}) from ${release.url}.`);
    }
    return readResponse(response);
}

async function readResponse(response) {
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
        size += chunk.length;
        check(size <= maxBytes, 'Timeline UI release exceeds download size limit.');
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

/** Must run before npm ci: npm resolves file dependencies before preinstall hooks. */
export async function ensureTimelinePackage(root, download = downloadRelease) {
    const provenance = JSON.parse(await readFile(path.join(root, 'docs/system-analyzer-provenance.json'), 'utf8'));
    const target = path.resolve(root, provenance.archive);
    check(path.dirname(target) === path.join(path.resolve(root), '.work', 'dependencies'), 'Invalid Timeline UI cache path.');
    try {
        if (sha256(await readFile(target)) === provenance.sha256) return target;
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const archive = unpackRelease(await download(provenance.release), provenance);
    await mkdir(path.dirname(target), { recursive: true });
    const temporary = target + '.' + randomUUID() + '.tmp';
    try {
        await writeFile(temporary, archive, { flag: 'wx' });
        await rename(temporary, target);
    } finally { await rm(temporary, { force: true }); }
    return target;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const root = fileURLToPath(new URL('..', import.meta.url));
    ensureTimelinePackage(root).then(target => console.log(`Timeline UI package ready: ${path.relative(root, target)}`))
        .catch(error => { console.error(error.message); process.exitCode = 1; });
}
