// generated with AI
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openSource } from '../../src/backend/sdsSource';

const cleanup: Array<() => Promise<void>> = [];
function block(tick: number, payload: Buffer) {
    const bytes = Buffer.alloc(8 + payload.length);
    bytes.writeUInt32LE(tick);
    bytes.writeUInt32LE(payload.length, 4);
    payload.copy(bytes, 8);
    return bytes;
}
async function fixture(contents: Buffer, metadata?: string | null) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-rich-diagnostics-'));
    const filePath = path.join(directory, 'recording.sds');
    const metadataPath = path.join(directory, 'recording.sds.yml');
    fs.writeFileSync(filePath, contents);
    if (typeof metadata === 'string') { fs.writeFileSync(metadataPath, metadata); }
    const source = await openSource(metadata === undefined ? { filePath, format: 'live-data-size' } :
        { filePath, metadataPath, format: 'live-numeric' }, { signal: new AbortController().signal, notify: async () => {} });
    cleanup.push(async () => { await source.dispose(); fs.rmSync(directory, { recursive: true, force: true }); });
    return { source, filePath, metadataPath };
}
afterEach(async () => { await Promise.all(cleanup.splice(0).map(dispose => dispose())); });

describe('structured SDS catalogue diagnostics', () => {
    it('reports a growing payload as informational with original timeslot and byte offset, then errors on trusted finalization', async () => {
        const { source, filePath } = await fixture(Buffer.concat([block(0, Buffer.from([1])), block(1234, Buffer.from([2, 3, 4])).subarray(0, 9)]));
        expect(source.catalogue().streams[0]).toMatchObject({ diagnostics: [{ severity: 'info', file: filePath, byteOffset: 9, timeslot: 1234,
            message: expect.stringContaining('1 of 3 bytes'), guidance: 'Wait for the writer to complete the trailing block.' }] });
        expect(source.catalogue().streams[0].status).toBeUndefined();
        expect(source.catalogue().streams[0]).not.toHaveProperty('error');
        expect(source.catalogue()).toHaveProperty('diagnostics', source.catalogue().streams[0].diagnostics);
        expect(source.inspect({ streamId: 'sds', time: 0 })).toMatchObject({ size: 1 });
        if (!('finalize' in source)) { throw new Error('Expected live source'); }
        await expect(source.finalize()).rejects.toMatchObject({ code: 'readFailed' });
        expect(source.catalogue().streams[0]).toMatchObject({ status: 'error', error: expect.stringContaining('incomplete trailing block'), diagnostics: [{ severity: 'error', file: filePath,
            byteOffset: 9, timeslot: 1234, guidance: 'Check the transfer or recapture the recording.' }] });
    });

    it('omits an unknown timeslot for an incomplete header', async () => {
        const { source, filePath } = await fixture(Buffer.from([1, 2]));
        const diagnostic = source.catalogue().streams[0].diagnostics?.[0];
        expect(diagnostic).toMatchObject({ severity: 'info', file: filePath, byteOffset: 0 });
        expect(diagnostic).not.toHaveProperty('timeslot');
    });

    it('identifies malformed complete record locations without publishing speculative coverage', async () => {
        const { source, filePath } = await fixture(Buffer.concat([block(0, Buffer.from([1, 2])), block(1000, Buffer.from([3]))]),
            'sds:\n  sample-frequency: 1000\n  content:\n    - {value: reading, type: uint16_t}\n');
        expect(source.catalogue()).toMatchObject({ range: null, streams: [{ status: 'error', diagnostics: [{ severity: 'error', file: filePath,
            byteOffset: 10, timeslot: 1000, message: expect.stringContaining('Validated 1 complete blocks before the failure'),
            guidance: expect.stringContaining('producer layout') }] }] });
        expect(source.catalogue().streams[0].blockCount).toBeUndefined();
        expect(() => source.inspect({ streamId: 'sds', time: 0 })).toThrow(/payload does not match/);
    });

    it('attributes metadata read failures to the selected metadata file without inventing a block location', async () => {
        const { source, metadataPath } = await fixture(block(0, Buffer.from([1])), null);
        const diagnostic = source.catalogue().streams[0].diagnostics?.[0];
        expect(diagnostic).toMatchObject({ severity: 'error', file: metadataPath, message: expect.stringContaining('Cannot load SDS metadata') });
        expect(source.catalogue().streams[0]).toHaveProperty('error', diagnostic?.message);
        expect(diagnostic).not.toHaveProperty('byteOffset');
        expect(diagnostic).not.toHaveProperty('timeslot');
    });
});
