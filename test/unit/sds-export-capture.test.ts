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
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setImmediate as yieldTurn } from 'node:timers/promises';

vi.mock('node:timers/promises', async importOriginal => {
    const actual = await importOriginal<typeof import('node:timers/promises')>();
    return { ...actual, setImmediate: vi.fn(actual.setImmediate) };
});
import { openSource, type SdsSourceOptions } from '../../src/backend/sdsSource';

const directories: string[] = [];
const readers: Array<{ dispose(): void | Promise<void> }> = [];
const context = () => ({ signal: new AbortController().signal, notify: async () => {} });
function block(tick: number, data: Buffer) {
    const result = Buffer.alloc(8 + data.length);
    result.writeUInt32LE(tick);
    result.writeUInt32LE(data.length, 4);
    data.copy(result, 8);
    return result;
}
async function fixture(contents: Buffer, metadata?: string, live = false, onCatalogue?: () => void) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-capture-'));
    directories.push(directory);
    const filePath = path.join(directory, 'recording.sds');
    const metadataPath = path.join(directory, 'recording.sds.yml');
    fs.writeFileSync(filePath, contents);
    // Separate later rewrites from the initial mtime even within one Windows clock tick.
    const initialTime = new Date('2000-01-01T00:00:00Z');
    fs.utimesSync(filePath, initialTime, initialTime);
    if (metadata !== undefined) { fs.writeFileSync(metadataPath, metadata); }
    const options: SdsSourceOptions = metadata === undefined
        ? { filePath, format: live ? 'live-data-size' : 'standalone-data-size' }
        : { filePath, metadataPath, format: live ? 'live-metadata' : 'static-metadata' };
    const source = await openSource(options, { ...context(), notify: async event => { if (event === 'catalogue') { onCatalogue?.(); } } });
    readers.push(source);
    return { source, filePath };
}
afterEach(async () => {
    vi.useRealTimers();
    vi.mocked(yieldTurn).mockClear();
    await Promise.all(readers.splice(0).map(reader => reader.dispose()));
    for (const directory of directories.splice(0)) { fs.rmSync(directory, { recursive: true, force: true }); }
});

describe('SDS portable capture conversion', () => {
    it.each([false, true])('preserves sub-tick PCM samples in fine rasters and captures (live=%s)', async live => {
        const values = Array.from({ length: 16 }, (_, i) => i % 2 ? 8192 : -8192);
        const payload = Buffer.alloc(values.length * 2);
        values.forEach((value, i) => payload.writeInt16LE(value, i * 2));
        const { source } = await fixture(block(215309, payload),
            'sds:\n  sample-frequency: 16000\n  content:\n    - audio: {bit-depth: 16, channels: 1}\n', live);
        const t0 = 215.309;
        const graph = await source.viewport({ signalId: 'audio:0' },
            { t0, dt: 1 / 160000, width: 160, start: t0, end: t0 + 0.001 }, context());
        expect(graph.points).toHaveLength(16);
        for (const [i, point] of graph.points!.entries()) {
            expect(point.min).toBe(values[i] / 32768);
            expect(point.max).toBe(point.min);
            expect(point.next).toBe(point.min);
            if (i) { expect(point.x).toBeGreaterThan(graph.points![i - 1].x); }
        }
        const capture = await source.exportCapture({}, context());
        const samples = capture.streams[0].signals[0].samples;
        expect(samples).toHaveLength(16);
        samples.forEach((sample, i) => {
            expect(sample.time).toBeCloseTo(t0 + i / 16000, 12);
            expect(sample.timeslot).toBe(215309);
        });
    });

    it('preserves all ordered fields, original bytes, YAML, labels, rounded timestamps and empty blocks', async () => {
        const metadata = 'sds:\n  name: Measurements\n  tick-frequency: 100\n  sample-frequency: 8\n  header:\n    - {value: sequence, type: uint16_t}\n  content:\n    - {value: reading, type: int16_t, scale: 0.5, offset: -1}\n    - {value: state, type: uint8_t, class: labels}\n  classes:\n    - class: labels\n      values: {2: car}\n';
        const payload = Buffer.from([23, 0, 20, 0, 2, 40, 0, 7]);
        const { source } = await fixture(Buffer.concat([block(100, payload), block(200, Buffer.alloc(0))]), metadata);
        const capture = await source.exportCapture({}, context());
        expect(capture).toMatchObject({ sdsProfile: 'local-v1', unit: 's', start: 1, end: 2, streams: [{
            sdsMetadata: metadata,
            signals: [
                { id: 'header:sequence', samples: [{ time: 1, value: 23, rawValue: 23, blockIndex: 0 }] },
                { id: 'content:reading', samples: [{ time: 1, value: 9, rawValue: 20 }, { time: 1.13, value: 19, rawValue: 40 }] },
                { id: 'content:state', samples: [{ time: 1, value: 2, display: '2 (car)' }, { time: 1.13, value: 7, display: '7 (?)' }] },
            ], blocks: [
                { time: 1, timeslot: 100, size: 8, sdsPayloadBase64: payload.toString('base64'), header: { sequence: 23 },
                    records: [{ reading: 9, state: '2 (car)' }, { reading: 19, state: '7 (?)' }] },
                { time: 2, timeslot: 200, size: 0, header: {}, records: [] },
            ],
        }] });
    });

    it.each([8, 16, 24, 32])('preserves original %s-bit PCM bytes, WAV framing and continuous frame period', async bitDepth => {
        const width = bitDepth / 8;
        const payload = Buffer.alloc(width * 4);
        if (bitDepth === 32) { [-0.25, 0.625, 0, 1].forEach((value, i) => payload.writeFloatLE(value, 4 * i)); } else { for (let i = 0; i < payload.length; i++) { payload[i] = i * 7; } }
        const { source } = await fixture(block(1000, payload), `sds:\n  sample-frequency: 10\n  content:\n    - audio: {bit-depth: ${bitDepth}, channels: 2}\n`);
        const capture = await source.exportCapture({}, context());
        const blocks = capture.streams[0]?.blocks as Array<{ audio: { src: string; framePeriod: number }; size: number }>;
        const wav = Buffer.from(blocks[0].audio.src.split(',')[1], 'base64');
        const offset = bitDepth === 32 ? 58 : 44;
        expect(wav.subarray(offset, offset + payload.length)).toEqual(payload);
        expect(wav.readUInt16LE(20)).toBe(bitDepth === 32 ? 3 : 1);
        expect(blocks[0]).toMatchObject({ size: payload.length, audio: { start: 1, end: 1.2, framePeriod: 0.1 } });
    });

    it('preserves full-resolution raster frames, raw payload and explicit empty-block coverage', async () => {
        const payload = Buffer.from([12, 240]);
        const { source } = await fixture(Buffer.concat([block(1000, payload), block(2000, Buffer.alloc(0))]),
            'sds:\n  content:\n    - image: {pixel_format: RAW8, width: 2, height: 1}\n');
        const capture = await source.exportCapture({}, context());
        expect(capture.streams).toMatchObject([{ kind: 'image', blocks: [
            { time: 1, end: 2, sdsPayloadBase64: payload.toString('base64'), frames: [{ time: 1, end: 2, width: 2, height: 1, src: expect.stringContaining('data:image/png;base64,') }] },
            { time: 2, size: 0 },
        ] }]);
    });

    it('honors explicit stream restriction and rejects unknown streams and unsupported measurement-only requests', async () => {
        const { source } = await fixture(block(1000, Buffer.from([9])));
        expect(await source.exportCapture({ streamIds: [] }, context())).toMatchObject({ start: 0, end: 0, streams: [], catalogue: { signals: [], streams: [] } });
        await expect(source.exportCapture({ streamIds: ['other'] }, context())).rejects.toMatchObject({ code: 'unknownTarget' });
        await expect(source.exportCapture({ measurementsOnly: true }, context())).rejects.toMatchObject({ code: 'unsupportedFormat' });
        expect(await source.exportCapture({}, context())).toMatchObject({ streams: [{ blocks: [{ sdsPayloadBase64: 'CQ==', records: [{ data_size: 1 }] }] }] });
    });

    it('retains every field and the full interval when GUI signal selection accompanies a stream assignment', async () => {
        const { source } = await fixture(Buffer.concat([block(0, Buffer.from([1, 9])), block(1000, Buffer.from([2, 8]))]),
            'sds:\n  sample-frequency: 1000\n  content:\n    - {value: first, type: uint8_t}\n    - {value: second, type: uint8_t}\n');
        const selection = { streamIds: ['sds'], signalIds: ['content:first'], start: 0.5, end: 0.75 };
        const capture = await source.exportCapture(selection, context());
        expect(capture).toMatchObject({ start: 0, end: 1, streams: [{
            signals: [{ id: 'content:first', samples: [{ time: 0, value: 1 }, { time: 1, value: 2 }] },
                { id: 'content:second', samples: [{ time: 0, value: 9 }, { time: 1, value: 8 }] }],
            blocks: [{ records: [{ first: 1, second: 9 }] }, { records: [{ first: 2, second: 8 }] }],
        }] });
    });

    it('rejects incomplete live captures rather than exporting a plausible complete prefix', async () => {
        const { source } = await fixture(Buffer.concat([block(1000, Buffer.from([9])), Buffer.from([1])]), undefined, true);
        await expect(source.exportCapture({}, context())).rejects.toMatchObject({ code: 'readFailed' });
    });

    it('rejects a live capture superseded during asynchronous conversion', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        let notified!: () => void;
        const refreshed = new Promise<void>(resolve => { notified = resolve; });
        const { source, filePath } = await fixture(block(1000, Buffer.from([9])), undefined, true, notified);
        let resume!: () => void;
        vi.mocked(yieldTurn).mockImplementationOnce(() => new Promise<void>(resolve => { resume = resolve; }));
        const capture = source.exportCapture({}, context());
        const rejected = expect(capture).rejects.toMatchObject({ code: 'readFailed' });
        fs.writeFileSync(filePath, block(1000, Buffer.from([10])));
        await vi.advanceTimersByTimeAsync(250);
        await refreshed;
        resume();
        await rejected;
    });

    it('rejects source size and observation budget overflow without producing partial captures', async () => {
        const huge = await fixture(block(0, Buffer.alloc(4 * 1024 * 1024)));
        await expect(huge.source.exportCapture({}, context())).rejects.toThrow(/4 MiB source limit/);
        const metadata = 'sds:\n  sample-frequency: 1000000\n  content:\n    - {value: first, type: uint8_t}\n    - {value: second, type: uint8_t}\n    - {value: third, type: uint8_t}\n';
        const many = await fixture(Buffer.concat([block(0, Buffer.alloc(3)), block(1000, Buffer.alloc(262143))]), metadata);
        await expect(many.source.exportCapture({}, context())).rejects.toThrow(/262144-observation limit/);
    });

    it('rejects oversized JSON and aborts or static mutations while capture yields', async () => {
        const metadata = 'sds:\n  sample-frequency: 1000000\n  content:\n    - {value: reading, type: uint8_t}\n';
        const huge = await fixture(block(0, Buffer.alloc(200000)), metadata);
        await expect(huge.source.exportCapture({}, context())).rejects.toThrow(/8 MiB JSON limit/);
        const { source, filePath } = await fixture(block(0, Buffer.from([9])));
        const capture = source.exportCapture({}, context());
        fs.writeFileSync(filePath, block(0, Buffer.from([10])));
        await expect(capture).rejects.toMatchObject({ code: 'readFailed' });
        const controller = new AbortController();
        controller.abort();
        await expect(huge.source.exportCapture({}, { signal: controller.signal })).rejects.toThrow();
    });
});
