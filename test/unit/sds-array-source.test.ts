// generated with AI
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openSource } from '../../src/backend/sdsSource';

const cleanup: Array<() => Promise<void>> = [];
const context = () => ({ signal: new AbortController().signal, notify: async () => {} });
async function fixture(payload: Buffer, metadata: string) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-arrays-'));
    const filePath = path.join(directory, 'recording.sds');
    const metadataPath = path.join(directory, 'recording.sds.yml');
    const bytes = Buffer.alloc(8 + payload.length);
    bytes.writeUInt32LE(1000);
    bytes.writeUInt32LE(payload.length, 4);
    payload.copy(bytes, 8);
    fs.writeFileSync(filePath, bytes);
    fs.writeFileSync(metadataPath, metadata);
    try {
        const source = await openSource({ filePath, metadataPath, format: 'static-numeric' }, context());
        cleanup.push(async () => { await source.dispose(); fs.rmSync(directory, { recursive: true, force: true }); });
        return source;
    } catch (error) { fs.rmSync(directory, { recursive: true, force: true }); throw error; }
}
afterEach(async () => { await Promise.all(cleanup.splice(0).map(dispose => dispose())); });

describe('fixed SDS array fields', () => {
    it('inspects ordered header arrays and row-major matrices without inventing scalar graph signals', async () => {
        const metadata = 'sds:\n  sample-frequency: 1000\n  header:\n    - {value: flags, type: uint16_t, dim-x: 2}\n  content:\n    - {value: matrix, type: uint8_t, dim-x: 2, dim-y: 2, scale: 0.5, offset: 1}\n    - {value: scalar, type: uint16_t}\n';
        const payload = Buffer.from([5, 0, 7, 0, 2, 4, 6, 8, 9, 0, 10, 12, 14, 16, 11, 0]);
        const source = await fixture(payload, metadata);
        expect(source.catalogue().signals.map(signal => signal.id)).toEqual(['content:scalar']);
        expect(source.catalogue().streams[0].fields).toMatchObject([{ name: 'flags' }, { name: 'matrix' }, { name: 'scalar', signalId: 'content:scalar' }]);
        expect(source.catalogue().streams[0].fields[0]).not.toHaveProperty('signalId');
        expect(source.inspect({ streamId: 'sds', time: 1, recordOffset: 1, recordLimit: 1 })).toMatchObject({
            header: { flags: [5, 7] }, recordCount: 2, records: [{ matrix: [[6, 7], [8, 9]], scalar: 11 }],
        });
        expect(source.cursor({ signalId: 'content:scalar', time: 1.001 })).toMatchObject({ value: 11 });
        expect(() => source.cursor({ signalId: 'content:matrix', time: 1 })).toThrow(/Unknown SDS signal/);
        expect(await source.exportCapture({}, context())).toMatchObject({ streams: [{ sdsMetadata: metadata, blocks: [{
            sdsPayloadBase64: payload.toString('base64'), header: { flags: [5, 7] }, records: [
                { matrix: [[2, 3], [4, 5]], scalar: 9 }, { matrix: [[6, 7], [8, 9]], scalar: 11 },
            ],
        }] }] });
    });

    it('counts array elements in the inspection budget instead of merely counting field names', async () => {
        const source = await fixture(Buffer.alloc(40 * 512, 12), 'sds:\n  sample-frequency: 1000\n  content:\n    - {value: vector, type: uint8_t, dim-x: 512}\n');
        expect(source.catalogue().signals).toEqual([]);
        expect(() => source.inspect({ streamId: 'sds', time: 1 })).toThrow(/16384 values/);
        expect(source.inspect({ streamId: 'sds', time: 1, recordOffset: 0, recordLimit: 32 })?.records).toHaveLength(32);
        expect(() => source.inspect({ streamId: 'sds', time: 1, recordOffset: 0, recordLimit: 33 })).toThrow(/16384 values/);
        expect(source.inspect({ streamId: 'sds', time: 1, recordOffset: 32, recordLimit: 32 })).toMatchObject({ recordCount: 40, records: Array.from({ length: 8 }, () => ({ vector: Array(512).fill(12) })) });
    });

    it('applies class labels independently to each array element', async () => {
        const source = await fixture(Buffer.from([2, 7]), 'sds:\n  sample-frequency: 1000\n  content:\n    - {value: classes, type: uint8_t, dim-x: 2, class: labels}\n  classes:\n    - class: labels\n      values: {2: car}\n');
        expect(source.catalogue().streams[0].diagnostics ?? []).toEqual([]);
        expect(source.inspect({ streamId: 'sds', time: 1 })).toMatchObject({ records: [{ classes: ['2 (car)', '7 (?)'] }] });
    });

    it.each([0, -1, 1.5, 16385])('rejects unsupported array dimensions %s explicitly', async dimension => {
        await expect(fixture(Buffer.from([1]), `sds:\n  sample-frequency: 1000\n  content:\n    - {value: vector, type: uint8_t, dim-x: ${dimension}}\n`)).rejects.toThrow(/dimensions/);
    });
});
