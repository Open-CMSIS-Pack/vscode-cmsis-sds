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
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadRelease, ensureTimelinePackage, unpackRelease } from '../../scripts/fetch-timeline-ui.mjs';

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const archive = '.work/dependencies/cmsis-timeline-ui-test.tgz';
const payload = Buffer.from('reviewed tarball bytes');
function fixture(name = path.basename(archive)) {
    const filename = Buffer.from(name), compressed = deflateRawSync(payload);
    // Like the GitHub asset, the local header uses bit 3 and zero length fields.
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 6);
    local.writeUInt16LE(8, 8); local.writeUInt16LE(filename.length, 26);
    const descriptor = Buffer.alloc(16); descriptor.writeUInt32LE(0x08074b50);
    descriptor.writeUInt32LE(compressed.length, 8); descriptor.writeUInt32LE(payload.length, 12);
    const directory = Buffer.alloc(46); directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(8, 8);
    directory.writeUInt16LE(8, 10); directory.writeUInt32LE(compressed.length, 20);
    directory.writeUInt32LE(payload.length, 24); directory.writeUInt16LE(filename.length, 28);
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
    end.writeUInt32LE(directory.length + filename.length, 12);
    end.writeUInt32LE(local.length + filename.length + compressed.length + descriptor.length, 16);
    const zip = Buffer.concat([local, filename, compressed, descriptor, directory, filename, end]);
    const provenance = { archive, package: 'cmsis-timeline-ui', version: 'test', sha256: hash(payload), release: { sha256: hash(zip) } };
    const root = mkdtempSync(path.join(os.tmpdir(), 'timeline-release-')); roots.push(root);
    mkdirSync(path.join(root, 'docs')); writeFileSync(path.join(root, 'docs/system-analyzer-provenance.json'), JSON.stringify(provenance));
    return { root, zip, provenance, target: path.join(root, archive) };
}

describe('pinned Timeline UI release bootstrap', () => {
    it('accepts a data-descriptor ZIP, writes verified bytes, and reuses the cache offline', async () => {
        const { root, zip, target } = fixture();
        const download = vi.fn(async () => zip);
        expect(await ensureTimelinePackage(root, download)).toBe(target);
        expect(readFileSync(target)).toEqual(payload);
        expect(await ensureTimelinePackage(root, async () => { throw Error('offline'); })).toBe(target);
        expect(download).toHaveBeenCalledTimes(1);
    });
    it('checks the npm archive name independently of the release cache filename', () => {
        const { zip, provenance } = fixture();
        provenance.archive = '.work/dependencies/cmsis-timeline-ui-next.tgz';
        expect(unpackRelease(zip, provenance)).toEqual(payload);
        provenance.version = 'next';
        expect(() => unpackRelease(zip, provenance)).toThrow('Unexpected package');
    });
    it('repairs a corrupt cache only after verifying the replacement', async () => {
        const { root, zip, target } = fixture();
        mkdirSync(path.dirname(target), { recursive: true }); writeFileSync(target, 'corrupt');
        await ensureTimelinePackage(root, async () => zip);
        expect(readFileSync(target)).toEqual(payload);
    });
    it('rejects replaced release bytes without publishing a cache', async () => {
        const { root, zip, target } = fixture(); zip[40] ^= 1;
        await expect(ensureTimelinePackage(root, async () => zip)).rejects.toThrow('ZIP SHA-256');
        expect(existsSync(target)).toBe(false);
    });
    it('rejects an incorrect inner archive hash', () => {
        const { zip, provenance } = fixture(); provenance.sha256 = '0'.repeat(64);
        expect(() => unpackRelease(zip, provenance)).toThrow('package SHA-256');
    });
    it('rejects a different entry instead of extracting ZIP paths', () => {
        const { zip, provenance } = fixture('../other.tgz');
        expect(() => unpackRelease(zip, provenance)).toThrow('Unexpected package');
    });
    it('does not publish a cache after a failed download', async () => {
        const { root, target } = fixture();
        await expect(ensureTimelinePackage(root, async () => { throw Error('network failure'); })).rejects.toThrow('network failure');
        expect(existsSync(target)).toBe(false);
    });
    it('rejects a cache path outside the designated directory', async () => {
        const { root, zip, provenance } = fixture(); provenance.archive = '../outside.tgz';
        writeFileSync(path.join(root, 'docs/system-analyzer-provenance.json'), JSON.stringify(provenance));
        await expect(ensureTimelinePackage(root, async () => zip)).rejects.toThrow('cache path');
    });
});

describe('public Timeline UI download', () => {
    const release = { url: 'https://example.invalid/releases/cmsis-timeline-ui.zip' };
    const fetchMock = vi.fn();
    beforeEach(() => {
        fetchMock.mockReset();
        vi.stubGlobal('fetch', fetchMock);
    });
    afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

    it.each(['false', 'true'])('ignores GitHub credentials with GITHUB_ACTIONS=%s', async actions => {
        vi.stubEnv('GITHUB_ACTIONS', actions);
        vi.stubEnv('GH_TOKEN', 'unused-cli-token');
        vi.stubEnv('GITHUB_TOKEN', 'unused-workflow-token');
        fetchMock.mockResolvedValue(new Response('public release bytes'));
        expect(await downloadRelease(release)).toEqual(Buffer.from('public release bytes'));
        expect(fetchMock).toHaveBeenCalledExactlyOnceWith(release.url, {
            credentials: 'omit', signal: expect.any(AbortSignal),
        });
    });

    it('reports the release URL and HTTP status without retrying', async () => {
        fetchMock.mockResolvedValue(new Response('Not Found', { status: 404 }));
        await expect(downloadRelease(release)).rejects.toThrow(`Timeline UI download failed (HTTP 404) from ${release.url}.`);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('preserves network errors', async () => {
        fetchMock.mockRejectedValue(new Error('network failure'));
        await expect(downloadRelease(release)).rejects.toThrow('network failure');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('rejects responses exceeding the download limit', async () => {
        fetchMock.mockResolvedValue(new Response(new Uint8Array(8 * 1024 * 1024 + 1)));
        await expect(downloadRelease(release)).rejects.toThrow('download size limit');
    });

    it('reuses the verified cache without a network request', async () => {
        const { root, zip, target } = fixture();
        await ensureTimelinePackage(root, async () => zip);
        expect(await ensureTimelinePackage(root)).toBe(target);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
