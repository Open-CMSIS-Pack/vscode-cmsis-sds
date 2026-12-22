// generated with AI
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { openSource } from '../../src/backend/sdsSource';

const require = createRequire(import.meta.url);
const { RecordingSnapshot } = require('../../src/backend/report-runtime/examples/backends/viewer-backend/recording.js');
const context = () => ({ signal: new AbortController().signal, notify: async () => {} });
function block(tick: number, data: number[]) {
    const result = Buffer.alloc(8 + data.length);
    result.writeUInt32LE(tick);
    result.writeUInt32LE(data.length, 4);
    result.set(data, 8);
    return result;
}
const scenarios = [
    { kind: 'standalone', metadata: undefined, contents: Buffer.concat([block(1000, [1]), block(2000, []), block(3000, [2, 3]), block(3000, [4])]) },
    { kind: 'numeric including header-only and tied blocks', metadata: 'sds:\n  tick-frequency: 100\n  sample-frequency: 8\n  header:\n    - {value: header, type: uint16_t}\n  content:\n    - {value: reading, type: int16_t, scale: 0.5, offset: -1}\n',
        contents: Buffer.concat([block(100, [1, 0, 20, 0, 40, 0]), block(200, [2, 0]), block(250, []), block(300, [3, 0, 60, 0]), block(300, [4, 0, 80, 0])]) },
    { kind: 'audio', metadata: 'sds:\n  sample-frequency: 10\n  content:\n    - audio: {bit-depth: 16, channels: 2}\n',
        contents: Buffer.concat([block(1000, [0, 64, 0, 128, 0, 0, 0, 32]), block(2000, []), block(3000, [0, 32, 0, 0, 0, 64, 0, 32])]) },
    { kind: 'still image', metadata: 'sds:\n  content:\n    - image: {pixel_format: RAW8, width: 2, height: 1}\n',
        contents: Buffer.concat([block(1000, [12, 240]), block(2000, []), block(3000, [60, 120])]) },
    { kind: 'raw video', metadata: 'sds:\n  content:\n    - video: {pixel_format: RAW8, width: 2, height: 1, fps: 4}\n',
        contents: Buffer.concat([block(1000, [12, 240, 40, 80]), block(2000, []), block(3000, [60, 120])]) },
];

for (const scenario of scenarios) {
    describe(`connected/offline ${scenario.kind} parity`, () => {
        it('preserves cursor, inspection, navigation, Fit, XY reduction and gap/time-slot ranges at boundaries', async () => {
            const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-parity-'));
            const filePath = path.join(directory, 'recording.sds');
            const metadataPath = path.join(directory, 'recording.sds.yml');
            fs.writeFileSync(filePath, scenario.contents);
            if (scenario.metadata) { fs.writeFileSync(metadataPath, scenario.metadata); }
            const source = await openSource(scenario.metadata ? { filePath, metadataPath, format: 'static-metadata' } :
                { filePath, format: 'standalone-data-size' }, context());
            try {
                // Cross a JSON boundary, as the standalone HTML writer does.
                const capture = JSON.parse(JSON.stringify(await source.exportCapture({}, context())));
                const offline = new RecordingSnapshot(capture);
                expect(offline.fit({})).toEqual(source.fit({}));
                if (scenario.kind.startsWith('numeric')) {
                    for (const adapter of [source, offline]) {
                        expect(adapter.inspect({ streamId: 'sds', time: 2.5 })).toMatchObject({ timeslot: 250, size: 0, blockNumber: 3 });
                        expect(adapter.cursor({ signalId: 'content:reading', time: 2.5 })).toMatchObject({ timeslot: 100, value: 19 });
                        expect(adapter.cursor({ signalId: 'header:header', time: 2.5 })).toMatchObject({ timeslot: 200, value: 2 });
                    }
                }
                for (const signal of source.catalogue().signals) {
                    for (const [start, end] of [[-1, 4], [1, 1.13], [1.13, 3], [2, 2.5], [3, 4]]) {
                        for (const last of [false, true]) {
                            const params = { signalId: signal.id, start, end, limit: 2, last };
                            const native = await source.readAnalysisSamples(params, context());
                            expect(offline.readAnalysisSamples(params).map(({ time, value }: { time: number; value: number }) => ({ time, value })))
                                .toEqual(native);
                        }
                        const params = { signalId: signal.id, start, end };
                        expect(offline.statistics(params)).toEqual(await source.statistics(params, context()));
                    }
                }
                const signals = source.catalogue().signals.filter(signal => signal.graphType === 1);
                for (const time of [-1, 0.999, 1, 1.0004, 1.125, 1.13, 1.2, 1.499, 1.5, 1.999, 2, 2.001, 2.499, 2.5, 2.75, 2.999, 3, 3.001, 3.1, 3.25, 4]) {
                    for (const mode of ['at', 'previous', 'next']) {
                        const query = { scopeId: 1, time, mode };
                        expect(offline.timeSlot(query)).toEqual(source.timeSlot(query));
                    }
                    for (const signal of signals) {
                        for (const mode of ['snap', 'previous', 'next']) {
                            const query = { signalId: signal.id, time, mode };
                            expect(offline.transition(query)).toEqual(await source.transition(query, context()));
                        }
                        const params = { signalId: signal.id, time };
                        const connected = source.cursor(params);
                        if (connected === null) { expect(offline.cursor(params), `${signal.id} at ${time}`).toBeNull(); } else { expect(offline.cursor(params), `${signal.id} at ${time}`).toMatchObject(connected); }
                    }
                    const params = { streamId: 'sds', time, includeImage: false };
                    const inspected = source.inspect(params);
                    if (inspected === null) { expect(offline.inspect(params)).toBeNull(); } else { expect(offline.inspect(params)).toMatchObject(inspected); }
                    for (const mode of ['previous', 'next']) {
                        expect(offline.navigate({ time, mode })).toEqual(source.navigate({ time, mode }));
                    }
                    if (scenario.kind.includes('image') || scenario.kind === 'raw video') {
                        const params = { streamId: 'sds', time, action: 'image' };
                        const connected = await source.media(params, context());
                        if (connected === null) { expect(offline.media(params)).toBeNull(); } else { expect(offline.media(params)).toMatchObject(connected); }
                    }
                }
                for (const t0 of [0, 0.9, 1, 1.01, 1.13, 1.2, 1.999, 2, 2.01, 2.5, 2.99, 3, 3.001, 4]) {
                    for (const dt of [0.001, 0.1, 0.7]) {
                        const raster = { t0, dt, width: 10, start: t0, end: t0 + dt * 10 };
                        for (const signal of signals) {
                            expect(await offline.viewport({ signalId: signal.id, graphType: signal.graphType }, raster, context()), `${signal.id}, ${t0}, ${dt}`)
                                .toEqual(await source.viewport({ signalId: signal.id }, raster, context()));
                        }
                        expect(offline.ranges(1, raster), `${t0}, ${dt}`).toEqual(await source.ranges(1, raster, context()));
                        const noSlots = { ...raster, includeTimeSlots: false };
                        expect(offline.ranges(1, noSlots)).toEqual(await source.ranges(1, noSlots, context()));
                    }
                }
                if (scenario.kind === 'audio') {
                    for (const [time, end] of [[0, 4], [1.05, 1.2], [1.5, 2.5], [2.95, 3.15], [3.2, 4]]) {
                        const params = { action: 'audio', streamId: 'sds', time, end };
                        expect(offline.media(params)).toEqual(await source.media(params, context()));
                    }
                }
            } finally {
                await source.dispose();
                fs.rmSync(directory, { recursive: true, force: true });
            }
        });
    });
}


describe('PCM gap ranges', () => {
    it('keeps contiguous 10 ms blocks gap-free and preserves a one-tick gap at coarse zoom', async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-pcm-gaps-'));
        const filePath = path.join(directory, 'audio.sds');
        const metadataPath = path.join(directory, 'audio.sds.yml');
        const pcm = Array<number>(160 * 2).fill(0);
        fs.writeFileSync(filePath, Buffer.concat([44397, 44407, 44417, 44427, 44438].map(tick => block(tick, pcm))));
        fs.writeFileSync(metadataPath, 'sds:\n  tick-frequency: 1000\n  sample-frequency: 16000\n' +
            '  content:\n    - audio: {bit-depth: 16, channels: 1}\n');
        const source = await openSource({ filePath, metadataPath, format: 'static-metadata' }, context());
        try {
            const offline = new RecordingSnapshot(JSON.parse(JSON.stringify(await source.exportCapture({}, context()))));
            for (const reader of [source, offline]) {
                const raster = { start: 44.4, t0: 44.4, dt: 0.004, width: 8, end: 44.432, includeTimeSlots: false };
                expect(await reader.ranges(1, raster, context())).toEqual([]);
                // Only [44.437, 44.438) is missing. Both endpoints fall in column 9.
                expect(await reader.ranges(1, { ...raster, width: 12, end: 44.448 }, context()))
                    .toEqual([{ x1: 9, x2: 10, what: 0x01 }]);
            }
        } finally {
            await source.dispose();
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });
});

describe('offline analysis bounds and precision', () => {
    it('keeps media gaps inside their own stream extent when another channel lasts longer', () => {
        const stream = (id: string, end: number) => ({ id, start: 0, end, blockCount: 1 });
        const rangeScopes = [{ id: 1, streamId: 'camera' }, { id: 2, streamId: 'motion' }];
        const snapshot = new RecordingSnapshot({ sdsProfile: 'local-v1', unit: 's', start: 0, end: 10,
            catalogue: { unit: 's', streams: [stream('camera', 1), stream('motion', 10)], range: { start: 0, end: 10 },
                rangeScopes, signals: [], tree: [] }, streams: [
                { id: 'camera', kind: 'image', blocks: [{ time: 0, end: 1, size: 8 }] },
                { id: 'motion', kind: 'values', blocks: [{ time: 10, end: 10, size: 1 }] },
            ] });
        expect(snapshot.ranges(1, { start: 0, end: 12, t0: 0, dt: 1, width: 12, includeTimeSlots: false })).toEqual([]);
        expect(snapshot.exportCapture({ streamIds: ['camera'] }).catalogue).toMatchObject({
            range: { start: 0, end: 1 }, rangeScopes: [rangeScopes[0]], streams: [stream('camera', 1)],
        });
    });

    it('rejects malformed requests and oversized statistics instead of returning partial results', () => {
        const samples = Array.from({ length: 262145 }, (_, index) => ({ time: index, value: 1e308, blockIndex: 0 }));
        const signal = { id: 'a', streamId: 's', graphType: 1, analysis: { kind: 'scalar' } };
        const offline = new RecordingSnapshot({ sdsProfile: 'local-v1', unit: 's', start: 0, end: samples.length,
            catalogue: { sourceId: 'capture', unit: 's', signals: [signal], streams: [{ id: 's' }], tree: [], rangeScopes: [] },
            streams: [{ id: 's', kind: 'values', blocks: [{ time: 0, size: 1 }], signals: [{ ...signal, samples }] }],
        });
        expect(() => offline.statistics({ signalId: 'a' })).toThrow(/262144-observation/);
        expect(offline.statistics({ signalId: 'a', end: 2 })).toEqual({ count: 2, min: 1e308, max: 1e308, mean: 1e308 });
        expect(() => offline.readAnalysisSamples({ signalId: 'a', limit: 0 })).toThrow(/limit/);
        expect(() => offline.readAnalysisSamples({ signalId: 'a', start: 2, end: 1, limit: 2 })).toThrow(/bounds/);
        expect(() => offline.readAnalysisSamples({ signalId: 'missing', limit: 2 })).toThrow(/Unknown signal/);
        expect(() => new RecordingSnapshot({ streams: [] })).toThrow(/Invalid embedded/);
    });
});
