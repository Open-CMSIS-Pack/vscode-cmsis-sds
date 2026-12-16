// generated with AI
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';
import { openSource } from '../../src/backend/sdsSource';

const require = createRequire(import.meta.url);
const { RecordingSnapshot } = require('../../src/backend/report-runtime/examples/backends/viewer-backend/recording.js');
const cleanup: Array<() => Promise<void>> = [];
const context = () => ({ signal: new AbortController().signal, notify: async () => {} });
function block(tick: number, payload: Buffer) {
    const result = Buffer.alloc(8 + payload.length);
    result.writeUInt32LE(tick);
    result.writeUInt32LE(payload.length, 4);
    payload.copy(result, 8);
    return result;
}
async function fixture(contents: Buffer, metadata: string) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-analysis-'));
    const filePath = path.join(directory, 'recording.sds');
    const metadataPath = path.join(directory, 'recording.sds.yml');
    fs.writeFileSync(filePath, contents);
    fs.writeFileSync(metadataPath, metadata);
    const source = await openSource({ filePath, metadataPath, format: 'static-metadata' }, context());
    cleanup.push(async () => { await source.dispose(); fs.rmSync(directory, { recursive: true, force: true }); });
    return source;
}
afterEach(async () => { await Promise.all(cleanup.splice(0).map(dispose => dispose())); });

async function numeric() {
    const payload = Buffer.alloc(2 + 4 * 8);
    payload.writeUInt16LE(37);
    [0.1, 2.25, -3.5, 4.125].forEach((value, i) => payload.writeDoubleLE(value, 2 + i * 8));
    return fixture(block(1000, payload), 'sds:\n  sample-frequency: 8\n  header:\n    - {value: marker, type: uint16_t}\n  content:\n    - {value: reading, type: double, scale: 2, offset: 1}\n');
}

describe('SDS native analysis reads', () => {
    it('uses original scaled observations rather than viewport extrema and preserves first/last half-open subsets', async () => {
        const source = await numeric();
        const rows = await source.readAnalysisSamples({ signalId: 'content:reading', start: 1, end: 2, limit: 10 }, context());
        expect(rows).toEqual([{ time: 1, value: 1.2 }, { time: 1.125, value: 5.5 }, { time: 1.25, value: -6 }, { time: 1.375, value: 9.25 }]);
        const reduced = await source.viewport({ signalId: 'content:reading' }, { t0: 1, dt: 1, width: 1, start: 1, end: 2 }, context());
        expect(reduced.points).toHaveLength(1);
        for (const last of [false, true]) {
            expect(await source.readAnalysisSamples({ signalId: 'content:reading', start: 1.125, end: 1.375, limit: 1, last }, context()))
                .toEqual([rows[last ? 2 : 1]]);
        }
        expect(await source.readAnalysisSamples({ signalId: 'content:reading', start: 1.125, end: 1.125, limit: 10 }, context())).toEqual([]);
        expect(source.catalogue().signals).toMatchObject([
            { id: 'header:marker', analysis: { kind: 'scalar' } },
            { id: 'content:reading', analysis: { kind: 'scalar', sampleRate: 8 } },
        ]);
        expect(source.catalogue().signals[0].analysis).not.toHaveProperty('sampleRate');
        const snapshot = new RecordingSnapshot(await source.exportCapture({}, context()));
        expect(snapshot.readAnalysisSamples({ signalId: 'content:reading', start: 1, end: 2, limit: 10 })
            .map(({ time, value }: { time: number; value: number }) => ({ time, value }))).toEqual(rows);
    });

    it('computes statistics over every included observation with finite high-magnitude means', async () => {
        const source = await numeric();
        expect(await source.statistics({ signalId: 'content:reading', start: 1.125, end: 1.375 }, context()))
            .toEqual({ count: 2, min: -6, max: 5.5, mean: -0.25 });
        expect(await source.statistics({ signalId: 'content:reading', start: 2 }, context())).toBeNull();
        const data = Buffer.alloc(16);
        data.writeDoubleLE(1e308); data.writeDoubleLE(1e308, 8);
        const huge = await fixture(block(0, data), 'sds:\n  sample-frequency: 1000\n  content:\n    - {value: value, type: double}\n');
        expect(await huge.statistics({ signalId: 'content:value' }, context())).toEqual({ count: 2, min: 1e308, max: 1e308, mean: 1e308 });
    });

    it('uses native image frame brightness with padded stride and preserves it in exported snapshots', async () => {
        const payload = Buffer.from([10, 20, 250, 250, 30, 40, 250, 250]);
        const source = await fixture(block(1000, payload), 'sds:\n  content:\n    - image: {pixel_format: RAW8, width: 2, height: 2, stride_bytes: 4}\n');
        expect(source.catalogue().signals[0].analysis).toEqual({ kind: 'luma' });
        const rows = await source.readAnalysisSamples({ signalId: 'image', start: 0, end: 2, limit: 10 }, context());
        expect(rows).toHaveLength(1);
        expect(rows[0].time).toBe(1);
        expect(rows[0].value).toBeCloseTo(25, 12);
        const snapshot = new RecordingSnapshot(await source.exportCapture({}, context()));
        expect(snapshot.readAnalysisSamples({ signalId: 'image', start: 0, end: 2, limit: 10 })).toEqual(rows);
        expect(source.cursor({ signalId: 'image', time: 1 })).toBeNull();
    });

    it('rejects invalid sample queries and cancellation rather than returning misleading empty data', async () => {
        const source = await numeric();
        for (const params of [{ limit: 0 }, { limit: 1.5 }, { limit: 262145 }, { limit: 1, start: NaN }, { limit: 1, start: 2, end: 1 }, { limit: 1, last: 'yes' }]) {
            await expect(source.readAnalysisSamples({ signalId: 'content:reading', ...params }, context())).rejects.toMatchObject({ code: 'invalidRequest' });
        }
        await expect(source.readAnalysisSamples({ signalId: 'unknown', limit: 1 }, context())).rejects.toMatchObject({ code: 'unknownTarget' });
        const controller = new AbortController();
        const pending = source.readAnalysisSamples({ signalId: 'content:reading', limit: 1 }, { signal: controller.signal });
        controller.abort();
        await expect(pending).rejects.toThrow();
    });

    it('rejects exact statistics beyond the observation budget while allowing bounded first/last reads', async () => {
        const source = await fixture(Buffer.concat([block(0, Buffer.alloc(262144, 1)), block(1000, Buffer.from([2]))]),
            'sds:\n  sample-frequency: 1000000\n  content:\n    - {value: value, type: uint8_t}\n');
        await expect(source.statistics({ signalId: 'content:value' }, context())).rejects.toThrow(/262144-observation/);
        expect(await source.readAnalysisSamples({ signalId: 'content:value', limit: 1, last: true }, context())).toEqual([{ time: 1, value: 2 }]);
    });

    it('charges whole typed blocks against the analysis input budget even for one header observation each', async () => {
        const source = await fixture(Buffer.concat(Array.from({ length: 33 }, (_, i) => block(i * 1000, Buffer.alloc(256 * 1024, 1)))),
            'sds:\n  sample-frequency: 1000000\n  header:\n    - {value: marker, type: uint8_t}\n  content:\n    - {value: value, type: uint8_t}\n');
        expect(await source.readAnalysisSamples({ signalId: 'header:marker', limit: 32 }, context())).toHaveLength(32);
        await expect(source.readAnalysisSamples({ signalId: 'header:marker', limit: 33 }, context())).rejects.toThrow(/8 MiB input payload/);
    });
});
