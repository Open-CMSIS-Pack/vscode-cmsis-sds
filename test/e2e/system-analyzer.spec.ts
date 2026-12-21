// generated with AI
import { test, expect } from '@playwright/test';
import { randomFillSync } from 'node:crypto';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { connect, createServer as createTcpServer, type Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createFileSdsBackend, createSdsBackend, createStandaloneSdsBackend } from '../../src/backend/systemAnalyzer';
import { openSource } from '../../src/backend/sdsSource';
import { buildSystemAnalyzerHtml } from '../../src/viewer/systemAnalyzerHtml';

const root = path.resolve(__dirname, '..', '..');

function record(tick: number, size: number): Buffer {
    const buffer = Buffer.alloc(8 + size);
    buffer.writeUInt32LE(tick, 0);
    buffer.writeUInt32LE(size, 4);
    return buffer;
}

async function fixture(contents: Buffer, metadata?: string | null, discover = false, live?: true) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sds-rpc-'));
    const file = path.join(dir, discover ? 'fixture.1.sds' : 'fixture.sds');
    await fs.writeFile(file, contents);
    const metadataPath = path.join(dir, 'fixture.sds.yml');
    if (typeof metadata === 'string') { await fs.writeFile(metadataPath, metadata); }
    const backend = discover || live ? createFileSdsBackend(root, file, live && { live }) : metadata === undefined ? createStandaloneSdsBackend(root, file) :
        createSdsBackend(root, { filePath: file, format: 'static-numeric', metadataPath });
    return {
        backend,
        file,
        async dispose() {
            try { await backend.dispose(); } finally {
                await fs.unlink(file);
                if (typeof metadata === 'string') { await fs.unlink(metadataPath); }
                await fs.rmdir(dir);
            }
        },
    };
}

const numericMetadata = `sds:
  name: Measurements
  description: Fixture with a per-block header
  tick-frequency: 100
  sample-frequency: 8
  header:
    - value: reading
      type: uint16_t
  content:
    - value: reading
      type: int16_t
      scale: 0.5
      offset: -1
      unit: V
    - value: state
      type: uint8_t
`;

test('the webview identifies Timeline when the control fails to mount', async ({ page }) => {
    await page.route('https://assets.invalid/**', route => route.abort());
    const html = buildSystemAnalyzerHtml({ url: 'ws://127.0.0.1:1234/viewer', token: 'test', sourceId: 'test' },
        'https://assets.invalid', 'https://assets.invalid');
    await page.setContent(html);
    await expect(page.getByRole('alert')).toHaveText('Could not start Timeline.');
});

test('static backend resolves metadata for labelled partial recordings in precedence order', async () => {
    const testInfo = test.info();
    const workdir = testInfo.outputPath('recordings');
    const metadir = testInfo.outputPath('metadata');
    const recordingDir = path.join(workdir, 'nested');
    const mirroredDir = path.join(metadir, 'nested');
    const file = path.join(recordingDir, 'fixture.label.12.p.sds');
    const explicit = testInfo.outputPath('explicit.yml');
    const mirrored = path.join(mirroredDir, 'fixture.sds.yml');
    const direct = path.join(metadir, 'fixture.sds.yml');
    const adjacent = path.join(recordingDir, 'fixture.sds.yml');
    await fs.mkdir(recordingDir, { recursive: true });
    await fs.mkdir(mirroredDir, { recursive: true });
    await fs.writeFile(file, record(100, 8));
    for (const [candidate, label] of [[explicit, 'Explicit'], [mirrored, 'Mirrored'], [direct, 'Direct'], [adjacent, 'Adjacent']]) {
        await fs.writeFile(candidate, numericMetadata.replace('Measurements', label));
    }

    async function expectCatalogue(label: string, fieldName: string, options?: { metadataPath?: string; streamName?: string }) {
        const backend = createFileSdsBackend(root, file, { workdir, metadir, ...options });
        try {
            const binding = await backend.openView();
            const socket = new WebSocket(binding.url);
            try {
                await once(socket, 'open');
                const registered = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
                socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
                expect(await registered).toMatchObject({ catalogue: {
                    streams: [{ id: 'sds', label, fields: expect.arrayContaining([expect.objectContaining({ name: fieldName })]) }],
                    tree: [{ id: 'sds', label }],
                } });
                return binding.sourceId;
            } finally { socket.close(); }
        } finally { await backend.dispose(); }
    }

    const sourceId = await expectCatalogue('Explicit', 'reading', { metadataPath: explicit });
    expect(await expectCatalogue('Configured stream', 'reading', { metadataPath: explicit, streamName: 'Configured stream' })).toBe(sourceId);
    await fs.unlink(explicit);
    const missing = createFileSdsBackend(root, file, { workdir, metadir, metadataPath: explicit });
    try { await expect(missing.openView()).rejects.toThrow(/Cannot load SDS metadata.*ENOENT/); } finally { await missing.dispose(); }

    await fs.writeFile(mirrored, 'not a numeric layout');
    const invalid = createFileSdsBackend(root, file, { workdir, metadir });
    try { await expect(invalid.openView()).rejects.toThrow(/Cannot load SDS metadata.*fixture\.sds\.yml/); } finally { await invalid.dispose(); }
    await fs.writeFile(mirrored, numericMetadata.replace('Measurements', 'Mirrored'));
    await expectCatalogue('Mirrored', 'reading');
    await fs.unlink(mirrored);
    await expectCatalogue('Direct', 'reading');
    await fs.unlink(direct);
    await expectCatalogue('Adjacent', 'reading');
    await fs.unlink(adjacent);
    await expectCatalogue(path.basename(file), 'data_size');
    expect(await expectCatalogue('Configured stream', 'data_size', { streamName: 'Configured stream' })).toBe(sourceId);
    const unnamed = createFileSdsBackend(root, file, { streamName: '  ' });
    try { await expect(unnamed.openView()).rejects.toThrow(/nonempty configured SDS stream name/); } finally { await unnamed.dispose(); }
});

const pcmMetadata = `sds:
  tick-frequency: 10
  sample-frequency: 10
  content:
    - audio: {format: pcm, bit-depth: 8, channels: 2}
`;

async function checkStereoPcm(bitDepth: number) {
    const width = bitDepth / 8;
    const float = bitDepth === 32;
    const half = float ? 8 : 2 ** (bitDepth - 1);
    function encode(samples: number[]) {
        const payload = Buffer.alloc(samples.length * width);
        samples.forEach((sample, index) => {
            if (float) {
                payload.writeFloatLE(sample / half, index * width);
            } else if (width === 1) {
                payload.writeUInt8(sample + half, index);
            } else {
                payload.writeIntLE(sample, index * width, width);
            }
        });
        return payload;
    }
    const first = record(11, 4 * width);
    encode([-half, half - 1, -2, 2]).copy(first, 8);
    const next = record(13, 2 * width);
    encode([-3, 3]).copy(next, 8);
    const last = record(17, 2 * width);
    encode([-4, 4]).copy(last, 8);
    const distant = record(1_100_000, 2 * width);
    if (float) { distant.writeFloatLE(Infinity, 8); }
    const source = await fixture(Buffer.concat([first, next, record(15, 0), last, distant]),
        pcmMetadata.replace('bit-depth: 8', `bit-depth: ${bitDepth}`), true);
    try {
        const binding = await source.backend.openView();
        const socket = new WebSocket(binding.url);
        try {
            await once(socket, 'open');
            const registered = waitForFrame(socket, frame => ['registered', 'error'].includes(String(field(frame, 'type'))));
            socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
            const hello = await registered;
            expect(hello).toMatchObject({ catalogue: { capabilities: expect.arrayContaining(['media']), streams: [{
                kind: 'audio', audio: { format: 'pcm', bitDepth, channels: 2, sampleRate: 10 },
            }] } });
            const sessionId = field(hello, 'sessionId');
            let requestId = 0;
            function call(method: string, params: object) {
                const id = ++requestId;
                const response = waitForFrame(socket, frame => field(frame, 'requestId') === id);
                socket.send(JSON.stringify({ type: 'call', sessionId, method, requestId: id, params }));
                return response;
            }
            const media = (time: number, end: number) => call('media', { streamId: 'sds', action: 'audio', time, end });
            async function wave(time: number, end: number, start: number, samples: number[]) {
                const response = await media(time, end);
                expect(response).toMatchObject({ result: { start, end, src: expect.stringMatching(/^data:audio\/wav;base64,/) } });
                const bytes = Buffer.from(String(field(field(response, 'result'), 'src')).split(',')[1], 'base64');
                expect([bytes.readUInt16LE(20), bytes.readUInt16LE(22), bytes.readUInt32LE(24), bytes.readUInt16LE(34)]).toEqual([float ? 3 : 1, 2, 10, bitDepth]);
                if (float) {
                    expect(bytes.toString('ascii', 38, 42)).toBe('fact');
                    expect(bytes.readUInt32LE(46)).toBe(samples.length / 2);
                }
                const dataOffset = float ? 58 : 44;
                expect(bytes.readUInt32LE(dataOffset - 4)).toBe(samples.length * width);
                expect(bytes.subarray(dataOffset)).toEqual(encode(samples));
            }
            await wave(1, 1.8, 1.1, [-half, half - 1, -2, 2, -3, 3, 0, 0, 0, 0, 0, 0, -4, 4]);
            await wave(1.2, 1.3, 1.2, [-2, 2]);
            await wave(1.45, 1.7, 1.45, [0, 0, 0, 0, 0, 0]);
            expect(await media(0, 1.1)).toMatchObject({ result: null });
            expect(await media(1.8, 1.7)).toMatchObject({ type: 'error', code: 'invalidRequest' });
            expect(await media(1, 110_001)).toMatchObject({ type: 'error', code: 'unsupportedFormat', message: expect.stringContaining('1 MiB') });
            expect(await call('cursor', { signalId: 'audio:0', time: 1.1 })).toMatchObject({ result: { value: -1 } });
            expect(await call('cursor', { signalId: 'audio:0', time: 1.6 })).toMatchObject({ result: null });
            expect(await call('inspect', { streamId: 'sds', time: 1.5 })).toMatchObject({ result: { timeslot: 15, size: 0 } });
            if (float) {
                const error = { type: 'error', code: 'readFailed', message: expect.stringContaining('non-finite PCM sample') };
                expect(await call('cursor', { signalId: 'audio:0', time: 110_000 })).toMatchObject(error);
                expect(await call('inspect', { streamId: 'sds', time: 110_000 })).toMatchObject({ result: { size: 8, records: [] } });
                expect(await media(110_000, 110_001)).toMatchObject(error);
            }
        } finally { socket.close(); }
    } finally { await source.dispose(); }
}

for (const bitDepth of [8, 16, 24, 32]) {
    test(`packaged static worker clips ${bitDepth}-bit PCM, preserves interleaving and fills real gaps`, () => checkStereoPcm(bitDepth));
}

test('packaged static worker pads odd WAV chunks and clips at the end of the recording', async () => {
    const block = record(11, 3);
    Buffer.from([0x00, 0x80, 0xff]).copy(block, 8);
    const source = await fixture(block, pcmMetadata.replace('channels: 2', 'channels: 1'), true);
    try {
        const binding = await source.backend.openView();
        const socket = new WebSocket(binding.url);
        try {
            await once(socket, 'open');
            const registered = waitForFrame(socket, frame => ['registered', 'error'].includes(String(field(frame, 'type'))));
            socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
            const sessionId = field(await registered, 'sessionId');
            const result = waitForFrame(socket, frame => field(frame, 'requestId') === 1);
            socket.send(JSON.stringify({ type: 'call', sessionId, requestId: 1, method: 'media',
                params: { streamId: 'sds', action: 'audio', time: 1.15, end: 2 } }));
            const response = await result;
            expect(response).toMatchObject({ result: { start: 1.15, end: expect.closeTo(1.4, 12) } });
            const bytes = Buffer.from(String(field(field(response, 'result'), 'src')).split(',')[1], 'base64');
            expect(bytes.readUInt32LE(4)).toBe(40);
            expect(bytes.readUInt32LE(40)).toBe(3);
            expect([...bytes.subarray(44)]).toEqual([0x00, 0x80, 0xff, 0x00]);
        } finally { socket.close(); }
    } finally { await source.dispose(); }
});

test('packaged static worker rejects misaligned and unsupported PCM layouts', async () => {
    for (const [metadata, message] of [
        [pcmMetadata, /payload does not match/],
        [pcmMetadata.replace('bit-depth: 8', 'bit-depth: 64'), /Expected raw 8-, 16-, 24-, or 32-bit PCM/],
    ] as const) {
        const source = await fixture(record(11, 3), metadata, true);
        try { await expect(source.backend.openView()).rejects.toThrow(message); } finally { await source.dispose(); }
    }
});

const rasterMetadata = `sds:
  tick-frequency: 8
  content:
    - video: {pixel_format: RGB888, width: 2, height: 1, stride_bytes: 8, fps: 4, codec: raw}
`;

function imagePixels(page: import('@playwright/test').Page, result: unknown) {
    return page.evaluate(async src => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        return Array.from(ctx.getImageData(0, 0, image.width, image.height).data);
    }, String(field(result, 'src')));
}

test('packaged raw video produces browser-decodable frames and cropped filmstrip items without filling gaps', async ({ page }) => {
    const first = record(8, 16);
    Buffer.from([255, 0, 0, 0, 255, 0, 99, 99, 0, 0, 255, 255, 255, 255, 99, 99]).copy(first, 8);
    const source = await fixture(Buffer.concat([first, record(12, 0)]), rasterMetadata, true);
    try {
        const binding = await source.backend.openView();
        const socket = new WebSocket(binding.url);
        socket.binaryType = 'arraybuffer';
        try {
            await once(socket, 'open');
            const registered = waitForFrame(socket, frame => ['registered', 'error'].includes(String(field(frame, 'type'))));
            socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
            const hello = await registered;
            const sessionId = field(hello, 'sessionId');
            expect(hello).toMatchObject({ catalogue: {
                streams: [{ kind: 'image', image: { pixelFormat: 'RGB888', width: 2, height: 1 }, end: 1.5 }],
                signals: [{ id: 'image', graphType: 4 }],
            } });
            let requestId = 0;
            function call(method: string, time: number, params: object) {
                const id = ++requestId;
                const response = waitForFrame(socket, frame => field(frame, 'requestId') === id);
                socket.send(JSON.stringify({ type: 'call', sessionId, method, requestId: id,
                    params: { streamId: 'sds', time, ...params } }));
                return response;
            }
            const media = await call('media', 1.25, { action: 'image' });
            expect(media).toMatchObject({ result: { time: 1.25, width: 2, height: 1 } });
            expect(await imagePixels(page, field(media, 'result'))).toEqual([0, 0, 255, 255, 255, 255, 255, 255]);
            const inspect = await call('inspect', 1, { previewSize: { width: 1, height: 1 } });
            expect(inspect).toMatchObject({ result: { time: 1, end: 1.5, image: { time: 1, width: 1, height: 1 } } });
            expect(await imagePixels(page, field(field(inspect, 'result'), 'image'))).toEqual([255, 0, 0, 255]);
            expect(field(field(await call('inspect', 1.25, { includeImage: false }), 'result'), 'image')).toBeUndefined();
            expect(await call('media', 1.5, { action: 'image' })).toMatchObject({ result: null });
            expect(await call('inspect', 1.5, {})).toMatchObject({ result: { size: 0, records: [] } });
            expect(await call('inspect', 1, { previewSize: { width: 0, height: 1 } })).toMatchObject({ code: 'invalidRequest' });

            async function filmstrip(t0: number, dt: number, width: number, end: number): Promise<unknown[]> {
                const graph = waitForFrame(socket, frame => frame instanceof ArrayBuffer || field(frame, 'type') === 'viewportError');
                socket.send(JSON.stringify({ type: 'viewport', version: '1.0', sessionId, sourceId: binding.sourceId,
                    requestId: ++requestId, viewportRevision: requestId,
                    t0, dt, width, start: t0, end, rangeScopeIds: [],
                    traces: [{ traceId: 1, signalId: 'image', height: 1, graphType: 4 }],
                }));
                const frame = await graph;
                expect(frame, JSON.stringify(frame)).toBeInstanceOf(ArrayBuffer);
                return JSON.parse(Buffer.from(frame as ArrayBuffer).subarray(48).toString());
            }
            const items = await filmstrip(1.125, 0.125, 4, 1.625);
            expect(items).toMatchObject([{ x: 0, width: 1, time: 1 }, { x: 1, width: 2, time: 1.25 }]);
            expect(await imagePixels(page, items[0])).toEqual([0, 255, 0, 255]);
            expect(await filmstrip(1, 0.2, 3, 1.6)).toMatchObject([{ x: 0, width: 1, time: 1 }, { x: 1, width: 2, time: 1.25 }]);
        } finally { socket.close(); }
    } finally { await source.dispose(); }
});

test('packaged static raster validates complete frames, overlap and supported pixel layouts', async () => {
    const still = rasterMetadata.replace('video:', 'image:').replace(', fps: 4, codec: raw', '');
    for (const [data, metadata, message] of [
        [record(8, 7), rasterMetadata, /payload does not match/],
        [record(8, 16), still, /payload does not match/],
        [Buffer.concat([record(8, 16), record(11, 0)]), rasterMetadata, /overlaps/],
        [record(8, 8), still.replace('RGB888', 'RAW10'), /Unsupported SDS raster pixel format/],
        [record(8, 8), still.replace('RGB888', 'NV12'), /Invalid SDS raster stride or chroma dimensions/],
    ] as const) {
        const source = await fixture(data, metadata, true);
        try { await expect(source.backend.openView()).rejects.toThrow(message); } finally { await source.dispose(); }
    }
    const source = await fixture(record(8, 8), still, true);
    try { await expect(source.backend.openView()).resolves.toMatchObject({ token: expect.any(String) }); } finally { await source.dispose(); }
});

for (const [format, samples, expected] of [
    ['RAW8', [9, 240, 7, 255], [9, 9, 9, 255, 240, 240, 240, 255, 7, 7, 7, 255, 255, 255, 255, 255]],
    ['RGB565', [0, 0xf8, 0xe0, 7, 31, 0, 255, 255], [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]],
    ['NV12', [0, 16, 32, 64, 128, 255], [178, 0, 0, 255, 194, 0, 16, 255, 210, 0, 32, 255, 242, 0, 64, 255]],
    ['NV21', [0, 16, 32, 64, 255, 128], [178, 0, 0, 255, 194, 0, 16, 255, 210, 0, 32, 255, 242, 0, 64, 255]],
] as const) {
    test(`packaged still image preserves ${format} pixels and stops at the final frame boundary`, async ({ page }) => {
        const block = record(8, samples.length);
        Buffer.from(samples).copy(block, 8);
        const source = await fixture(block, `sds:\n  tick-frequency: 8\n  content:\n    - image: {pixel_format: ${format}, width: 2, height: 2}\n`, true);
        try {
            const binding = await source.backend.openView();
            const socket = new WebSocket(binding.url);
            try {
                await once(socket, 'open');
                const registration = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
                socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
                const sessionId = field(await registration, 'sessionId');
                function media(requestId: number, time: number) {
                    const response = waitForFrame(socket, frame => field(frame, 'requestId') === requestId);
                    socket.send(JSON.stringify({ type: 'call', sessionId, method: 'media', requestId,
                        params: { streamId: 'sds', action: 'image', time } }));
                    return response;
                }
                const frame = await media(1, 1.124);
                expect(frame).toMatchObject({ result: { time: 1, width: 2, height: 2 } });
                expect(await imagePixels(page, field(frame, 'result'))).toEqual(expected);
                expect(await media(2, 1.125)).toMatchObject({ result: null });
            } finally { socket.close(); }
        } finally { await source.dispose(); }
    });
}

for (const budget of ['decode budget', 'encoded response budget'] as const) {
    test(`packaged Filmstrip rejects requests above the cumulative ${budget}`, async () => {
        const decode = budget === 'decode budget';
        const metadata = rasterMetadata.replace('RGB888, width: 2, height: 1, stride_bytes: 8',
            `${decode ? 'RAW8' : 'RGB888'}, width: 1920, height: 1080`);
        const frameBytes = 1920 * 1080 * (decode ? 1 : 3);
        const first = record(8, decode ? 4 * frameBytes : frameBytes);
        const last = record(decode ? 16 : 10, frameBytes);
        if (!decode) {
            randomFillSync(first.subarray(8));
            randomFillSync(last.subarray(8));
        }
        const source = await fixture(Buffer.concat([first, last]), metadata, true);
        const dt = decode ? 0.25 : 1 / 8192;
        const height = decode ? 1 : 1080;
        try {
            const binding = await source.backend.openView();
            const socket = new WebSocket(binding.url);
            socket.binaryType = 'arraybuffer';
            try {
                await once(socket, 'open');
                const registration = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
                socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
                const sessionId = field(await registration, 'sessionId');
                async function viewport(requestId: number, width: number) {
                    const response = waitForFrame(socket, frame => frame instanceof ArrayBuffer || field(frame, 'requestId') === requestId);
                    socket.send(JSON.stringify({ type: 'viewport', version: '1.0', sessionId, sourceId: binding.sourceId,
                        requestId, viewportRevision: requestId, t0: 1, dt, width, start: 1, end: 1 + width * dt,
                        rangeScopeIds: [], traces: [{ traceId: 1, signalId: 'image', height, graphType: 4 }],
                    }));
                    return response;
                }
                expect(await viewport(1, decode ? 4 : 1900)).toBeInstanceOf(ArrayBuffer);
                expect(await viewport(2, decode ? 5 : 2048 + 1900)).toMatchObject({
                    type: 'viewportError', code: 'unsupportedFormat', message: expect.stringContaining(budget),
                });
            } finally { socket.close(); }
        } finally { await source.dispose(); }
    });
}

for (const layout of ['audio', 'video', 'still'] as const) {
    test(`packaged live ${layout} publishes media only after the trailing block is complete`, async ({ page }) => {
        const audio = layout === 'audio';
        const kind = audio ? 'audio' : 'image';
        const metadata = audio ? pcmMetadata : layout === 'still'
            ? rasterMetadata.replace('video:', 'image:').replace(', fps: 4, codec: raw', '') : rasterMetadata;
        const file = test.info().outputPath('capture.p.sds');
        const metadataPath = test.info().outputPath('capture.sds.yml');
        const start = audio ? 1.1 : 1.25;
        const first = record(audio ? 10 : 8, audio ? 2 : 8);
        const next = record(audio ? 11 : 10, audio ? 2 : 8);
        Buffer.from(audio ? [3, 251] : [10, 20, 30, 40, 50, 60]).copy(next, 8);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(metadataPath, metadata);
        await fs.writeFile(file, Buffer.concat([first, next.subarray(0, 9)]));
        const backend = createSdsBackend(root, { filePath: file, format: 'live-metadata', metadataPath });
        try {
            const binding = await backend.openView();
            const socket = new WebSocket(binding.url);
            try {
                await once(socket, 'open');
                const registered = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
                socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
                const hello = await registered;
                expect(hello).toMatchObject({ dataRevision: 1, catalogue: { streams: [{ kind,
                    diagnostics: [{ message: expect.stringContaining('Validated 1 complete block;') }] }] } });
                expect(field(hello, 'catalogue')).not.toMatchObject({ streams: [{ blockCount: expect.anything() }] });
                const sessionId = field(hello, 'sessionId');
                function media(requestId: number) {
                    const reply = waitForFrame(socket, frame => field(frame, 'requestId') === requestId);
                    socket.send(JSON.stringify({ type: 'call', sessionId, method: 'media', requestId,
                        params: { action: kind, streamId: 'sds', time: start, ...(audio ? { end: 1.2 } : {}) } }));
                    return reply;
                }
                expect(await media(1)).toMatchObject({ result: null });
                const refreshed = waitForFrame(socket, frame => field(frame, 'type') === 'catalogue' && field(frame, 'dataRevision') === 2);
                await fs.appendFile(file, next.subarray(9));
                expect(await refreshed).toMatchObject({ catalogue: { streams: [{ kind, blockCount: 2,
                    end: expect.closeTo(audio ? 1.2 : layout === 'still' ? 1.375 : 1.5, 12) }] } });
                const result = field(await media(2), 'result');
                if (audio) {
                    expect(result).toMatchObject({ start, end: 1.2 });
                    const src = String(field(result, 'src'));
                    expect(Buffer.from(src.split(',')[1], 'base64').subarray(44)).toEqual(Buffer.from([3, 251]));
                } else {
                    expect(result).toMatchObject({ time: start, width: 2, height: 1 });
                    expect(await imagePixels(page, result)).toEqual([10, 20, 30, 255, 40, 50, 60, 255]);
                }
                const catalogue = (revision: number) => waitForFrame(socket,
                    frame => field(frame, 'type') === 'catalogue' && field(frame, 'dataRevision') === revision);
                if (audio) {
                    const overlap = catalogue(3);
                    await fs.appendFile(file, next);
                    expect(await overlap).toMatchObject({ catalogue: { range: null, streams: [{ status: 'error',
                        diagnostics: [{ message: expect.stringMatching(/block at byte 10: content timing.*overlaps.*Validated 1 complete block/) }] }] } });
                    expect(await media(3)).toMatchObject({ type: 'error', code: 'readFailed' });

                    const replaced = catalogue(4);
                    const handle = await fs.open(file, 'r+');
                    try { await handle.write(Buffer.from([42]), 0, 1, 8); } finally { await handle.close(); }
                    expect(await replaced).toMatchObject({ catalogue: { range: null, streams: [{ status: 'error',
                        diagnostics: [{ message: expect.stringMatching(/block at byte 10: content timing.*overlaps.*Validated 1 complete block/) }] }] } });
                    expect(await media(4)).toMatchObject({ type: 'error', code: 'readFailed' });

                    const recovered = catalogue(5);
                    await fs.truncate(file, first.length + next.length);
                    expect(await recovered).toMatchObject({ catalogue: { streams: [{ blockCount: 2 }] } });
                    expect(field(await media(5), 'result')).toEqual(result);
                } else if (layout === 'video') {
                    const failed = catalogue(3);
                    await fs.writeFile(metadataPath, metadata.replace('RGB888', 'unsupported'));
                    expect(await failed).toMatchObject({ catalogue: { range: null, streams: [{ id: 'sds', status: 'error' }] } });
                    expect(await media(3)).toMatchObject({ type: 'error', code: 'readFailed' });

                    const recovered = catalogue(4);
                    const replacement = Buffer.from(next);
                    replacement.fill(99, 8);
                    await fs.writeFile(file, replacement);
                    await fs.writeFile(metadataPath, metadata);
                    expect(await recovered).toMatchObject({ catalogue: { streams: [{ id: 'sds', blockCount: 1, start, end: 1.5 }] } });
                    expect(await imagePixels(page, field(await media(4), 'result'))).toEqual([99, 99, 99, 255, 99, 99, 99, 255]);
                }
            } finally { socket.close(); }
        } finally { await backend.dispose(); }
    });
}

test('packaged numeric worker preserves fields, samples, and block inspection', async () => {
    const block = record(100, 8);
    Buffer.from([0x34, 0x12, 0xfc, 0xff, 1, 22, 0, 2]).copy(block, 8);
    const last = Buffer.from(block);
    last.writeUInt32LE(300);
    const headerOnly = record(250, 2);
    headerOnly.writeUInt16LE(7, 8);
    const metadata = numericMetadata.replace('  content:', '  classes:\n    - {class: object, values: {2: car}}\n  content:')
        .replace('type: uint8_t', 'type: uint8_t\n      class: object\n      scale: 2\n      offset: 10');
    const source = await fixture(Buffer.concat([block, record(200, 0), headerOnly, last]), metadata);
    try {
        const binding = await source.backend.openView();
        const socket = new WebSocket(binding.url);
        socket.binaryType = 'arraybuffer';
        await once(socket, 'open');
        const registered = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
        socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
        const hello = await registered;
        const sessionId = field(hello, 'sessionId');
        expect(hello).toMatchObject({ catalogue: { range: { start: 1, end: 3.13 }, streams: [{
            label: 'Measurements', description: 'Fixture with a per-block header', fields: [
                { name: 'reading', signalId: 'header:reading', section: 'header' },
                { name: 'reading', signalId: 'content:reading', section: 'content', unit: 'V' },
                { name: 'state', signalId: 'content:state', section: 'content' },
            ],
        }] } });

        let requestId = 0;
        function call(method: string, params: object) {
            const id = ++requestId;
            const result = waitForFrame(socket, frame => field(frame, 'requestId') === id);
            socket.send(JSON.stringify({ type: 'call', sessionId, method, requestId: id, params }));
            return result;
        }
        expect(await call('fit', {})).toMatchObject({ result: { start: 1, end: 3.13 } });
        expect(await call('inspect', { streamId: 'sds', time: 1.2 })).toMatchObject({ result: {
            time: 1, timeslot: 100, size: 8, blockCount: 4, header: { reading: 4660 }, records: [
                { reading: -3, state: '1 (?)' }, { reading: 10, state: '2 (car)' },
            ],
        } });
        expect(await call('cursor', { signalId: 'content:reading', time: 1.129 })).toMatchObject({ result: { time: 1, value: -3 } });
        expect(await call('cursor', { signalId: 'content:reading', time: 1.13 })).toMatchObject({ result: { time: 1.13, value: 10 } });
        expect(await call('cursor', { signalId: 'content:state', time: 1.13 })).toMatchObject({ result: { value: 2, display: '2 (car)' } });
        expect(await call('cursor', { signalId: 'header:reading', time: 1.13 })).toMatchObject({ result: { time: 1, value: 4660 } });
        expect(await call('cursor', { signalId: 'content:reading', time: 2 })).toMatchObject({ result: { time: 1.13, timeslot: 100, value: 10 } });
        expect(await call('inspect', { streamId: 'sds', time: 2 })).toMatchObject({ result: { size: 0, header: {}, records: [] } });
        expect(await call('cursor', { signalId: 'content:reading', time: 2.5 })).toMatchObject({ result: { time: 1.13, timeslot: 100, value: 10 } });
        expect(await call('cursor', { signalId: 'header:reading', time: 2.5 })).toMatchObject({ result: { time: 2.5, value: 7 } });
        expect(await call('inspect', { streamId: 'sds', time: 2.5 })).toMatchObject({ result: { size: 2, header: { reading: 7 }, records: [] } });

        const graph = waitForFrame(socket, frame => field(frame, 'type') === 'viewportError' ||
            (frame instanceof ArrayBuffer && new DataView(frame).getUint8(10) === 1));
        socket.send(JSON.stringify({
            type: 'viewport', version: '1.0', sessionId, sourceId: binding.sourceId, requestId: 100, viewportRevision: 1,
            t0: 1, dt: 0.1, width: 2, start: 1, end: 1.2, rangeScopeIds: [],
            traces: [{ traceId: 1, signalId: 'content:reading', height: 50, graphType: 1, scale: { mode: 'auto' } }],
        }));
        const frame = await graph;
        expect(frame).toBeInstanceOf(ArrayBuffer);
        const packet = Buffer.from(frame as ArrayBuffer);
        expect([packet.readDoubleLE(48), packet.readDoubleLE(56)]).toEqual([-3, 10]);
        expect([...packet.subarray(64)]).toEqual([1, 0, 0, 128, 255, 143]);
        const classifiedGraph = waitForFrame(socket, frame => field(frame, 'type') === 'viewportError' || frame instanceof ArrayBuffer);
        socket.send(JSON.stringify({
            type: 'viewport', version: '1.0', sessionId, sourceId: binding.sourceId, requestId: 101, viewportRevision: 2,
            t0: 1, dt: 0.1, width: 2, start: 1, end: 1.2, rangeScopeIds: [],
            traces: [{ traceId: 1, signalId: 'content:state', height: 50, graphType: 1, scale: { mode: 'auto' } }],
        }));
        const classified = await classifiedGraph;
        expect(classified).toBeInstanceOf(ArrayBuffer);
        const classifiedPacket = Buffer.from(classified as ArrayBuffer);
        expect([classifiedPacket.readDoubleLE(48), classifiedPacket.readDoubleLE(56)]).toEqual([1, 2]);
        await fs.truncate(source.file, 8);
        expect(await call('cursor', { signalId: 'header:reading', time: 1 })).toMatchObject({ type: 'error', code: 'readFailed' });
    } finally { await source.dispose(); }
});

test('live data-size worker distinguishes pending tails, rewrites and missing files', async () => {
    const file = test.info().outputPath('live.p.sds');
    const first = record(1000, 2);
    const second = record(2000, 3);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, Buffer.concat([first, second.subarray(0, 4)]));
    const backend = createFileSdsBackend(root, file, { live: true });
    try {
        const binding = await backend.openView();
        const socket = new WebSocket(binding.url);
        try {
            await once(socket, 'open');
            const catalogue = (type: string) => waitForFrame(socket, frame => field(frame, 'type') === type);
            let update = catalogue('registered');
            socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
            const hello = await update;
            expect(hello).toMatchObject({ dataRevision: 1, catalogue: { streams: [{ diagnostics: [{ message: expect.stringMatching(/header at byte 10.*Validated 1 complete block;/) }] }] } });
            expect(field(hello, 'catalogue')).not.toMatchObject({ streams: [{ blockCount: expect.anything() }] });
            let requestId = 0;
            function call(method: string, params: object) {
                const id = ++requestId;
                const reply = waitForFrame(socket, frame => field(frame, 'requestId') === id);
                socket.send(JSON.stringify({ type: 'call', sessionId: field(hello, 'sessionId'), method, requestId: id, params }));
                return reply;
            }
            const play = () => call('play', { time: 1, start: 1, end: 10, rate: 0.01, streamId: 'sds' });
            const stopped = () => waitForFrame(socket, frame => field(frame, 'type') === 'playback' && field(frame, 'playing') === false);
            const inspection = field(await call('inspect', { streamId: 'sds', time: 2 }), 'result');
            expect(inspection).toMatchObject({ time: 1, size: 2, records: [{ data_size: 2 }] });
            expect(inspection).not.toHaveProperty('blockCount');
            expect(await play()).toMatchObject({ result: { playing: true, streamId: 'sds' } });

            update = catalogue('catalogue');
            await fs.appendFile(file, second.subarray(4, 9));
            const pendingPayload = await update;
            expect(pendingPayload).toMatchObject({ dataRevision: 1, catalogue: { streams: [{ diagnostics: [{ message: expect.stringContaining('1 of 3 bytes') }] }] } });
            expect(field(pendingPayload, 'catalogue')).not.toMatchObject({ streams: [{ blockCount: expect.anything() }] });

            update = catalogue('catalogue');
            const appended = catalogue('data');
            await fs.appendFile(file, second.subarray(9));
            expect(await appended).toMatchObject({ dataRevision: 2, range: { start: 1, end: 2 } });
            expect(await update).toMatchObject({ dataRevision: 2, catalogue: { streams: [{ blockCount: 2 }] } });
            expect(await call('inspect', { streamId: 'sds', time: 2 })).toMatchObject({ result: { time: 2, size: 3, blockCount: 2 } });
            expect(await call('seek', { time: 3 })).toMatchObject({ result: { playing: true, streamId: 'sds' } });

            update = catalogue('catalogue');
            const reset = stopped();
            const rewritten = Buffer.concat([first, second]);
            // Payload-only rewrite: the header and file length do not reveal this reset.
            rewritten[8] = 1;
            const handle = await fs.open(file, 'r+');
            try { await handle.write(rewritten, 0, rewritten.length, 0); } finally { await handle.close(); }
            expect(await update).toMatchObject({ dataRevision: 3, catalogue: { streams: [{ blockCount: 2 }] } });
            expect(await reset).not.toHaveProperty('streamId');
            expect(await call('seek', { time: 3, playing: true })).toMatchObject({ result: { time: 3, playing: false } });

            expect(await play()).toMatchObject({ result: { playing: true } });
            update = catalogue('catalogue');
            const failed = stopped();
            await fs.unlink(file);
            expect(await update).toMatchObject({ dataRevision: 4, catalogue: { range: null, streams: [{ status: 'error', diagnostics: [{ message: expect.stringContaining('ENOENT') }] }] } });
            expect(await failed).not.toHaveProperty('streamId');
            expect(await play()).toMatchObject({ type: 'error', code: 'readFailed' });
            expect(await call('fit', {})).toMatchObject({ type: 'error', code: 'readFailed', message: expect.stringContaining('ENOENT') });

            update = catalogue('catalogue');
            await fs.writeFile(file, record(3000, 4));
            expect(await update).toMatchObject({ dataRevision: 5, catalogue: { range: { start: 3, end: 3 }, streams: [{ blockCount: 1 }] } });
            expect(await play()).toMatchObject({ result: { playing: true, streamId: 'sds' } });

            update = catalogue('catalogue');
            await fs.truncate(file, 4 * 1024 * 1024 + 1);
            expect(await update).toMatchObject({ dataRevision: 6, catalogue: { streams: [{ status: 'error', diagnostics: [{ message: expect.stringContaining('4 MiB') }] }] } });
        } finally { socket.close(); }
    } finally { await backend.dispose(); }
});

test('live viewport snapshots retain graph values and ranges across refresh', async () => {
    const file = test.info().outputPath('capture.p.sds');
    const metadataPath = test.info().outputPath('capture.sds.yml');
    const block = record(100, 5);
    block.writeInt16LE(12, 10);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, block);
    await fs.writeFile(metadataPath, numericMetadata);
    const { promise: refreshed, resolve } = Promise.withResolvers<void>();
    const signal = new AbortController().signal;
    const source = await openSource({ filePath: file, format: 'live-numeric', metadataPath }, {
        signal,
        async notify(event) { if (event === 'catalogue') { resolve(); } },
    });
    try {
        if (!('snapshot' in source)) { throw new Error('Expected a live source.'); }
        const raster = { t0: 1, dt: 1, width: 2, start: 1, end: 3 };
        const trace = { signalId: 'content:reading' };
        const snapshot = source.snapshot(raster, { signal });
        block.writeInt16LE(-8, 10);
        writeFileSync(file, Buffer.concat([block, record(200, 0)]));
        const params = { time: 1, signalId: 'content:reading' };
        expect(source.cursor(params)).toMatchObject({ value: 5 });
        await refreshed;
        expect(source.cursor(params)).toMatchObject({ value: -5 });
        const updated = source.snapshot(raster, { signal });
        expect((await snapshot.viewport(trace, raster, { signal })).points).toEqual([{ x: 0, min: 5, max: 5, next: 5 }]);
        expect((await updated.viewport(trace, raster, { signal })).points).toEqual([{ x: 0, min: -5, max: -5, next: -5 }]);
        expect(await snapshot.ranges(1, raster, { signal })).toEqual([{ x1: 0, x2: 0, what: 0x17 }]);
        expect(await updated.ranges(1, raster, { signal })).toEqual([{ x1: 0, x2: 0, what: 0x17 }, { x1: 1, x2: 1, what: 0x17 }]);
    } finally { await source.dispose(); }
});

test('live numeric worker revises complete payloads and metadata and recovers from errors', async () => {
    const file = test.info().outputPath('numeric.p.sds');
    const metadataPath = test.info().outputPath('numeric.sds.yml');
    const first = record(100, 5);
    first.writeInt16LE(12, 10);
    const second = Buffer.from(first);
    second.writeUInt32LE(200);
    second.writeInt16LE(24, 10);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const classifiedMetadata = numericMetadata.replace('  content:', '  classes:\n    - {class: object, values: {0: car}}\n  content:')
        .replace('type: uint8_t', 'type: uint8_t\n      class: object');
    await fs.writeFile(metadataPath, classifiedMetadata);
    await fs.writeFile(file, Buffer.concat([first, second.subarray(0, 11)]));
    const streamName = 'Configured live measurements';
    const backend = createSdsBackend(root, { filePath: file, format: 'live-numeric', metadataPath, streamName });
    try {
        const binding = await backend.openView();
        const socket = new WebSocket(binding.url);
        try {
            await once(socket, 'open');
            const catalogue = (type: string) => waitForFrame(socket, frame => field(frame, 'type') === type);
            const registered = catalogue('registered');
            socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
            const hello = await registered;
            expect(hello).toMatchObject({ dataRevision: 1, catalogue: { streams: [{
                diagnostics: [{ message: expect.stringContaining('3 of 5 bytes') }], label: streamName }], tree: [{ label: streamName }] } });
            let requestId = 0;
            function cursor(time: number, signalId = 'content:reading') {
                const id = ++requestId;
                const result = waitForFrame(socket, frame => field(frame, 'requestId') === id);
                socket.send(JSON.stringify({ type: 'call', sessionId: field(hello, 'sessionId'), method: 'cursor', requestId: id,
                    params: { signalId, time } }));
                return result;
            }
            expect(await cursor(2)).toMatchObject({ result: { time: 1, value: 5 } });
            expect(await cursor(2, 'content:state')).toMatchObject({ result: { value: 0, display: '0 (car)' } });

            let updated = catalogue('catalogue');
            await fs.appendFile(file, second.subarray(11));
            expect(await updated).toMatchObject({ dataRevision: 2, catalogue: { range: { start: 1, end: 2 } } });
            expect(await cursor(2)).toMatchObject({ result: { time: 2, value: 11 } });

            updated = catalogue('catalogue');
            await fs.appendFile(file, record(300, 3));
            const damaged = await updated;
            expect(damaged).toMatchObject({ dataRevision: 3, catalogue: { range: null, streams: [{ status: 'error',
                diagnostics: [{ message: expect.stringMatching(/block at byte 26: payload does not match.*Check the recording and metadata paths, permissions, and producer layout.*Validated 2 complete blocks.*coverage is incomplete/) }] }] } });
            const damagedSource = createSdsBackend(root, { filePath: file, format: 'live-numeric', metadataPath });
            try {
                const damagedBinding = await damagedSource.openView();
                const damagedSocket = new WebSocket(damagedBinding.url);
                await once(damagedSocket, 'open');
                const damagedHello = waitForFrame(damagedSocket, frame => field(frame, 'type') === 'registered');
                damagedSocket.send(JSON.stringify({ type: 'register', version: '1.0', token: damagedBinding.token }));
                const damagedStream = field(await damagedHello, 'catalogue');
                expect(damagedStream).toMatchObject({ range: null, streams: [{ status: 'error',
                    diagnostics: [{ message: expect.stringContaining('Validated 2 complete blocks') }] }] });
                expect(damagedStream).not.toMatchObject({ streams: [{ blockCount: expect.any(Number) }] });
            } finally { await damagedSource.dispose(); }
            expect(await cursor(2)).toMatchObject({ type: 'error', code: 'readFailed' });

            updated = catalogue('catalogue');
            await fs.truncate(file, first.length + second.length);
            expect(await updated).toMatchObject({ dataRevision: 4, catalogue: { streams: [{ blockCount: 2 }] } });
            expect(await cursor(2)).toMatchObject({ result: { time: 2, value: 11 } });

            updated = catalogue('catalogue');
            const handle = await fs.open(file, 'r+');
            const reading = Buffer.alloc(2);
            reading.writeInt16LE(-8);
            try { await handle.write(reading, 0, reading.length, first.length + 10); } finally { await handle.close(); }
            expect(await updated).toMatchObject({ dataRevision: 5, catalogue: { streams: [{ blockCount: 2 }] } });
            expect(await cursor(2)).toMatchObject({ result: { time: 2, value: -5 } });

            updated = catalogue('catalogue');
            await fs.writeFile(metadataPath, numericMetadata.replace('Measurements', 'Renamed in metadata').replace('scale: 0.5', 'scale: 2'));
            expect(await updated).toMatchObject({ dataRevision: 6, catalogue: { streams: [{ blockCount: 2, label: streamName }],
                tree: [{ label: streamName }] } });
            expect(await cursor(2)).toMatchObject({ result: { time: 2, value: -17 } });

            updated = catalogue('catalogue');
            await fs.unlink(metadataPath);
            expect(await updated).toMatchObject({ dataRevision: 7, catalogue: { range: null, streams: [{ id: 'sds',
                label: streamName, status: 'error', diagnostics: [{ message: expect.stringMatching(/Cannot load SDS metadata.*ENOENT/) }] }] } });
            expect(await cursor(2)).toMatchObject({ type: 'error', code: 'readFailed' });

            updated = catalogue('catalogue');
            await fs.writeFile(metadataPath, numericMetadata.replace('sample-frequency: 8', 'sample-frequency: 0'));
            expect(await updated).toMatchObject({ dataRevision: 8, catalogue: { streams: [{ status: 'error',
                diagnostics: [{ message: expect.stringContaining('sds.sample-frequency') }] }] } });

            updated = catalogue('catalogue');
            await fs.writeFile(metadataPath, numericMetadata);
            expect(await updated).toMatchObject({ dataRevision: 9, catalogue: { range: { start: 1, end: 2 } } });
            expect(await cursor(2)).toMatchObject({ result: { time: 2, value: -5 } });

            updated = catalogue('catalogue');
            await fs.writeFile(metadataPath, `# Formatting-only change\n${numericMetadata}`);
            await fs.appendFile(file, Buffer.alloc(1));
            expect(await updated).toMatchObject({ dataRevision: 9, catalogue: { streams: [{
                diagnostics: [{ message: expect.stringMatching(/1 of 8 bytes.*Validated 2 complete blocks/) }] }] } });

            updated = catalogue('catalogue');
            await fs.writeFile(metadataPath, classifiedMetadata);
            expect(await updated).toMatchObject({ dataRevision: 10 });
            updated = catalogue('catalogue');
            await fs.writeFile(metadataPath, classifiedMetadata.replace('0: car', '0: bus'));
            expect(await updated).toMatchObject({ dataRevision: 11 });
            expect(await cursor(2, 'content:state')).toMatchObject({ result: { value: 0, display: '0 (bus)' } });
        } finally { socket.close(); }
    } finally { await backend.dispose(); }
});

for (const [problem, diagnostic] of [
    ['missing metadata', /Cannot load SDS metadata.*ENOENT/],
    ['invalid metadata', /requires an explicit sds\.sample-frequency/],
    ['missing recording', /ENOENT.*numeric\.0\.p\.sds/],
] as const) {
    test(`live numeric worker recovers from ${problem} at startup`, async () => {
        const file = test.info().outputPath('numeric.0.p.sds');
        const metadataPath = test.info().outputPath('numeric.sds.yml');
        await fs.mkdir(path.dirname(file), { recursive: true });
        if (problem !== 'missing recording') { await fs.writeFile(file, record(100, 5)); }
        if (problem !== 'missing metadata') {
            await fs.writeFile(metadataPath, problem === 'invalid metadata' ? numericMetadata.replace('  sample-frequency: 8\n', '') : numericMetadata);
        }
        const backend = createFileSdsBackend(root, file, { live: true, streamName: 'Capture',
            ...(problem === 'missing metadata' ? { metadataPath } : {}) });
        try {
            const binding = await backend.openView();
            const socket = new WebSocket(binding.url);
            try {
                await once(socket, 'open');
                const registered = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
                socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
                const hello = await registered;
                const initial = field(hello, 'catalogue');
                expect(initial).toMatchObject({ range: null, sourceId: binding.sourceId, signals: [], capabilities: [],
                    streams: [{ id: 'sds', label: 'Capture', status: 'error', fields: [], diagnostics: [{ message: expect.stringMatching(diagnostic) }] }] });
                expect(initial).not.toMatchObject({ streams: [{ blockCount: expect.anything() }] });
                function inspect(requestId: number) {
                    const reply = waitForFrame(socket, frame => field(frame, 'requestId') === requestId);
                    socket.send(JSON.stringify({ type: 'call', sessionId: field(hello, 'sessionId'), method: 'inspect', requestId,
                        params: { streamId: 'sds', time: 1 } }));
                    return reply;
                }
                expect(await inspect(1)).toMatchObject({ type: 'error', code: 'readFailed' });
                const updated = waitForFrame(socket, frame => field(frame, 'type') === 'catalogue');
                if (problem === 'missing recording') {
                    await fs.writeFile(file, record(100, 5));
                } else {
                    await fs.writeFile(metadataPath, numericMetadata);
                }
                const recovered = await updated;
                expect(recovered).toMatchObject({ dataRevision: 2, catalogue: { sourceId: binding.sourceId,
                    streams: [{ id: 'sds', label: 'Capture', blockCount: 1 }] } });
                expect(field(recovered, 'catalogue')).not.toMatchObject({ streams: [{ diagnostics: expect.anything() }] });
                expect(await inspect(2)).toMatchObject({ result: { streamId: 'sds', blockCount: 1, records: [{ reading: -1 }] } });
            } finally { socket.close(); }
        } finally { await backend.dispose(); }
    });
}

for (const [name, contents, metadata, error] of [
    ['missing configured metadata', record(100, 0), null, /Cannot load SDS metadata.*ENOENT/],
    ['invalid explicit frequency', record(100, 0), numericMetadata.replace('sample-frequency: 8', 'sample-frequency: 0'), /sds\.sample-frequency/],
    ['unsupported field layout', record(100, 8), numericMetadata.replace('type: int16_t', 'type: int16_t\n      width: 4'), /Unsupported numeric metadata field.*\.width/],
    ['unresolved class', record(100, 8), numericMetadata.replace('type: uint8_t', 'type: uint8_t\n      class: missing'), /Invalid class reference missing in sds\.content\[1\]/],
    ['misaligned payload', record(100, 6), numericMetadata, /block at byte 0: payload does not match/],
    ['oversize payload', record(100, 256 * 1024 + 1), numericMetadata, /256 KiB read limit/],
] as const) {
    test(`packaged numeric worker rejects ${name}`, async () => {
        const source = await fixture(contents, metadata);
        try { await expect(source.backend.openView()).rejects.toThrow(error); } finally { await source.dispose(); }
    });
}

test('packaged numeric worker infers the rate and bounds inspection independently of payload size', async () => {
    const limit = 16_384;
    const atLimit = record(400, limit);
    atLimit[atLimit.length - 1] = 42;
    const source = await fixture(Buffer.concat([record(100, 1), record(200, 1), record(300, 1), atLimit,
        record(400 + limit * 100, limit + 1)]), `sds:
  tick-frequency: 100
  content:
    - value: state
      type: uint8_t
`);
    try {
        const binding = await source.backend.openView();
        const socket = new WebSocket(binding.url);
        await once(socket, 'open');
        const registered = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
        socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
        const hello = await registered;
        expect(hello).toMatchObject({ catalogue: { range: { start: 1, end: 4 + 2 * limit } } });
        function inspect(requestId: number, time: number) {
            const result = waitForFrame(socket, frame => field(frame, 'requestId') === requestId);
            socket.send(JSON.stringify({ type: 'call', sessionId: field(hello, 'sessionId'), method: 'inspect', requestId,
                params: { streamId: 'sds', time } }));
            return result;
        }
        const accepted = await inspect(1, 4);
        const records = field(field(accepted, 'result'), 'records');
        expect(records).toHaveLength(limit);
        expect(field(records, String(limit - 1))).toEqual({ state: 42 });
        expect(await inspect(2, 4 + limit)).toMatchObject({ type: 'error', code: 'unsupportedFormat',
            message: expect.stringContaining(`inspection exceeds ${limit} values`) });
    } finally { await source.dispose(); }
});

for (const [budget, blocks, signalId, diagnostic] of [
    ['observation', 1, 'content:sample', '262144-observation limit'],
    ['payload', 32, 'header:flag', '8 MiB input payload limit'],
] as const) {
    test(`packaged SDS graph enforces the exact per-trace ${budget} budget`, async () => {
        const blockBytes = 262144;
        const contents = Buffer.concat([
            ...Array.from({ length: blocks }, (_, i) => record(i * blockBytes, blockBytes)),
            record(blocks * blockBytes, 1),
        ]);
        contents[budget === 'payload' ? (blocks - 1) * (8 + blockBytes) + 8 : 7 + blockBytes] = 1;
        const header = budget === 'payload' ? '  header:\n    - {value: flag, type: uint8_t}\n' : '';
        const source = await fixture(contents, `sds:
  tick-frequency: ${blockBytes}
  sample-frequency: ${blockBytes}
${header}  content:
    - {value: sample, type: uint8_t}
`);
        try {
            const binding = await source.backend.openView();
            const socket = new WebSocket(binding.url);
            socket.binaryType = 'arraybuffer';
            try {
                await once(socket, 'open');
                const registered = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
                socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
                const sessionId = field(await registered, 'sessionId');
                let requestId = 0;
                function viewport(end: number) {
                    const id = ++requestId;
                    const binary = (frame: unknown, kind: number) => frame instanceof ArrayBuffer &&
                        new DataView(frame).getUint8(10) === kind && new DataView(frame).getUint32(16, true) === id;
                    const graph = waitForFrame(socket, frame => binary(frame, 1) ||
                        (field(frame, 'type') === 'viewportError' && field(frame, 'requestId') === id && field(frame, 'kind') === 'graph'));
                    const ranges = waitForFrame(socket, frame => binary(frame, 2) ||
                        (field(frame, 'type') === 'viewportError' && field(frame, 'requestId') === id && field(frame, 'kind') !== 'graph'));
                    socket.send(JSON.stringify({ type: 'viewport', version: '1.0', sessionId, sourceId: binding.sourceId,
                        requestId: id, viewportRevision: id, t0: 0, dt: end, width: 1, start: 0, end, rangeScopeIds: [1],
                        traces: [{ traceId: 1, signalId, height: 50, graphType: 1, scale: { mode: 'fixed', min: 0, max: 1 } }],
                    }));
                    return Promise.all([graph, ranges]);
                }
                const [atLimit] = await viewport(blocks);
                if (!(atLimit instanceof ArrayBuffer)) { throw new Error(`Expected XY graph: ${JSON.stringify(atLimit)}`); }
                const xy = new DataView(atLimit);
                expect(xy.getUint16(64, true)).toBe(1);
                expect(xy.getUint16(66, true)).toBe(0x9000);
                expect(xy.getUint16(68, true)).toBe(0xafff);
                const [overflow, ranges] = await viewport(blocks + 1);
                expect(overflow).toMatchObject({ type: 'viewportError', kind: 'graph', targetId: 1,
                    code: 'unsupportedFormat', message: expect.stringContaining(diagnostic) });
                expect(ranges).toBeInstanceOf(ArrayBuffer);
                const [narrowed] = await viewport(0.5);
                expect(narrowed).toBeInstanceOf(ArrayBuffer);
                expect(field(narrowed, 'byteLength')).toBeGreaterThan(64);
            } finally { socket.close(); }
        } finally { await source.dispose(); }
    });
}

function waitForFrame(socket: WebSocket, matches: (frame: unknown) => boolean): Promise<unknown> {
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            socket.removeEventListener('message', message);
            socket.removeEventListener('close', closed);
        };
        const closed = (event: CloseEvent) => {
            cleanup();
            reject(new Error(`WebSocket closed before expected frame: ${event.code} ${event.reason}`));
        };
        const message = (event: MessageEvent) => {
            const frame: unknown = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
            if (!matches(frame)) { return; }
            cleanup();
            resolve(frame);
        };
        socket.addEventListener('message', message);
        socket.addEventListener('close', closed);
    });
}

function field(frame: unknown, key: string): unknown {
    return frame !== null && typeof frame === 'object' && key in frame ? Reflect.get(frame, key) : undefined;
}

type ViewportConnection = {
    socket: WebSocket;
    viewport: (requestId: number) => object;
    sessionId: unknown;
    assign: (signalIds: string[]) => Promise<void>;
};

async function withViewportFixture(adapter: string, run: (socket: WebSocket, viewport: (requestId: number) => object, sessionId: unknown,
    connect: () => Promise<ViewportConnection>, assign: ViewportConnection['assign']) => Promise<void>) {
    const adapterPath = test.info().outputPath('viewport-adapter.cjs');
    await fs.mkdir(path.dirname(adapterPath), { recursive: true });
    await fs.writeFile(adapterPath, adapter);
    type FixtureBackend = ReturnType<typeof createSdsBackend>;
    const { BackendController }: { BackendController: new (options: { adapterPath: string }) => FixtureBackend } =
        createRequire(__filename)(path.join(root, 'out', 'system-analyzer', 'backend', 'controller.js'));
    const backend = new BackendController({ adapterPath });
    async function connect() {
        const binding = await backend.openView();
        const socket = new WebSocket(binding.url);
        socket.binaryType = 'arraybuffer';
        await once(socket, 'open');
        const registered = waitForFrame(socket, frame => ['registered', 'error'].some(type => field(frame, 'type') === type));
        socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
        const response = await registered;
        if (field(response, 'type') === 'error') { throw new Error(`Fixture registration failed: ${field(response, 'message')}`); }
        const sessionId = field(response, 'sessionId');
        const viewport = (requestId: number) => ({
            type: 'viewport', version: '1.0', sessionId, sourceId: binding.sourceId, requestId, viewportRevision: requestId,
            t0: 1, dt: 1, width: 2, start: 1, end: 3, rangeScopeIds: [1], traces: [],
        });
        return { socket, viewport, sessionId, assign: signalIds => backend.assignSignals([binding.token], signalIds) };
    }
    try {
        const { socket, viewport, sessionId, assign } = await connect();
        await run(socket, viewport, sessionId, connect, assign);
    } finally { await backend.dispose(); }
}

test('packaged worker rejects a pinned viewport result superseded during the read', async () => {
    await withViewportFixture(`exports.openSource = () => ({
        catalogue: () => ({ sourceId: 'revision-fixture', unit: 's', signals: [], rangeScopes: [{ id: 1 }] }),
        snapshot: () => ({ async ranges(_scope, _request, { notify }) {
            await notify('data');
            return [{ x1: 0, x2: 0, what: 0x17 }];
        } }),
    });`, async (socket, viewport) => {
        const result = waitForFrame(socket, frame => field(frame, 'requestId') === 1 || frame instanceof ArrayBuffer);
        socket.send(JSON.stringify(viewport(1)));
        expect(await result).toMatchObject({ type: 'viewportError', kind: 'ranges', targetId: 1, code: 'readFailed',
            requestId: 1, viewportRevision: 1, message: 'The source data changed during the request.' });
    });
});

test('cancelling one packaged viewport releases its snapshot without affecting an overlapping request', async () => {
    await withViewportFixture(`exports.openSource = () => {
        const started = Promise.withResolvers();
        const released = Promise.withResolvers();
        const methods = ['readStarted', 'readReleased'];
        return {
            catalogue: () => ({ sourceId: 'cancel-fixture', unit: 's', signals: [], rangeScopes: [{ id: 1 }] }),
            publicMethods: methods,
            viewerMethods: methods,
            readStarted: () => started.promise,
            readReleased: () => released.promise,
            snapshot: ({ requestId }) => ({
                async ranges(_scope, _request, { signal }) {
                    if (requestId === 1) {
                        started.resolve(true);
                        await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
                    }
                    return [{ x1: 0, x2: 0, what: 0x17 }];
                },
                release() { if (requestId === 1) released.resolve(true); },
            }),
        };
    };`, async (socket, viewport, sessionId) => {
        const send = (message: object) => socket.send(JSON.stringify(message));
        const call = (requestId: number, method: string) => {
            const result = waitForFrame(socket, frame => field(frame, 'requestId') === requestId);
            send({ type: 'call', sessionId, requestId, method });
            return result;
        };
        const cancelled: unknown[] = [];
        socket.addEventListener('message', ({ data }: MessageEvent) => {
            const frame: unknown = typeof data === 'string' ? JSON.parse(data) : data;
            if ((frame instanceof ArrayBuffer ? new DataView(frame).getUint32(16, true) : field(frame, 'requestId')) === 1) {
                cancelled.push(frame);
            }
        });
        send(viewport(1));
        expect(await call(3, 'readStarted')).toMatchObject({ result: true });
        const binary = waitForFrame(socket, frame => frame instanceof ArrayBuffer);
        send(viewport(2));
        const frame = await binary;
        if (!(frame instanceof ArrayBuffer)) { throw new Error('Expected a binary viewport frame.'); }
        expect(new DataView(frame).getUint32(16, true)).toBe(2);
        send({ type: 'viewportCancel', version: '1.0', sessionId, requestId: 1, viewportRevision: 1 });
        expect(await call(4, 'readReleased')).toMatchObject({ result: true });
        expect(cancelled).toEqual([]);
    });
});

test('packaged reassignment retires old reads only on the affected binding', async () => {
    await withViewportFixture(`exports.openSource = () => {
        const started = Promise.withResolvers();
        const reading = Promise.withResolvers();
        const released = Promise.withResolvers();
        const methods = ['ready', 'released'];
        return {
            catalogue: () => ({ sourceId: 'assignment-fixture', unit: 's',
                signals: [{ id: 'a', streamId: 'sds', graphType: 1, rangeScopeIds: [1] }], rangeScopes: [{ id: 1 }] }),
            viewerMethods: methods, publicMethods: methods,
            inspect(_params, { signal }) {
                const done = new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
                started.resolve();
                return done.then(() => ({ oldValue: 42 }));
            },
            ready: () => Promise.all([started.promise, reading.promise]).then(() => true),
            released: () => released.promise,
            snapshot({ requestId }) {
                return {
                    async ranges(_scope, _request, { signal }) {
                        if (requestId === 1) {
                            const done = new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
                            reading.resolve();
                            await done;
                        }
                        return [{ x1: 0, x2: 0, what: 0x17 }];
                    },
                    release() { if (requestId === 1) released.resolve(true); },
                };
            },
        };
    };`, async (socket, viewport, sessionId, connect, assign) => {
        const other = await connect();
        const call = (requestId: number, method: string, params?: object, target = { socket, sessionId }) => {
            const result = waitForFrame(target.socket, frame => field(frame, 'requestId') === requestId);
            target.socket.send(JSON.stringify({ type: 'call', sessionId: target.sessionId, requestId, method, params }));
            return result;
        };
        const oldFrames: unknown[] = [];
        socket.addEventListener('message', ({ data }: MessageEvent) => {
            if (data instanceof ArrayBuffer) { oldFrames.push(data); }
        });
        const inspect = call(3, 'inspect', { streamId: 'sds' });
        socket.send(JSON.stringify(viewport(1)));
        expect(await call(4, 'ready')).toMatchObject({ result: true });
        const interval = { time: 1, start: 1, end: 10, rate: 0.01, streamId: 'sds' };
        expect(await call(7, 'play', interval)).toMatchObject({ result: { playing: true } });
        expect(await call(7, 'play', interval, other)).toMatchObject({ result: { playing: true } });
        const catalogue = waitForFrame(socket, frame => field(frame, 'type') === 'catalogue');
        const paused = waitForFrame(socket, frame => field(frame, 'type') === 'playback' && field(frame, 'playing') === false);
        await assign([]);
        expect(await catalogue).toMatchObject({ catalogue: { signals: [], rangeScopes: [] } });
        expect(await paused).not.toHaveProperty('streamId');
        expect(await call(9, 'play', interval)).toMatchObject({ type: 'error', code: 'unknownTarget' });
        expect(await call(8, 'seek', { time: 2, playing: true })).toMatchObject({ result: { time: 2, playing: false } });
        expect(await call(8, 'seek', { time: 2, playing: true }, other)).toMatchObject({ result: { time: 2, playing: true } });
        expect(await inspect).toMatchObject({ type: 'error', code: 'readFailed', message: 'Viewer selection changed during the request.' });
        expect(await call(5, 'inspect', { streamId: 'sds' })).toMatchObject({ type: 'error', code: 'unknownTarget' });
        expect(await call(6, 'released')).toMatchObject({ result: true });
        expect(oldFrames).toEqual([]);
        const unaffected = waitForFrame(other.socket, frame => frame instanceof ArrayBuffer);
        other.socket.send(JSON.stringify(other.viewport(2)));
        expect(await unaffected).toBeInstanceOf(ArrayBuffer);
    });
});

test('selecting a signal preserves the stream inspection fields without assigning other signals', async () => {
    await withViewportFixture(`exports.openSource = () => ({
        catalogue: () => ({ sourceId: 'fields-fixture', unit: 's',
            streams: [{ id: 'sds', fields: [
                { name: 'status', section: 'header' },
                { name: 'x', section: 'content', signalId: 'x' },
                { name: 'y', section: 'content', signalId: 'y' },
            ] }],
            signals: [{ id: 'x', streamId: 'sds', graphType: 1 }, { id: 'y', streamId: 'sds', graphType: 1 }] }),
        inspect: () => ({ header: { status: 2 }, records: [{ x: 1, y: 3 }] }),
    });`, async (socket, _viewport, sessionId, _connect, assign) => {
        const catalogue = waitForFrame(socket, frame => field(frame, 'type') === 'catalogue');
        await assign(['x']);
        const result = field(await catalogue, 'catalogue');
        expect(field(result, 'signals')).toEqual([{ id: 'x', streamId: 'sds', graphType: 1 }]);
        expect(field(result, 'streams')).toEqual([{ id: 'sds', fields: [
            { name: 'status', section: 'header' },
            { name: 'x', section: 'content', signalId: 'x' },
            { name: 'y', section: 'content', signalId: 'y' },
        ] }]);
        const inspection = waitForFrame(socket, frame => field(frame, 'requestId') === 1);
        socket.send(JSON.stringify({ type: 'call', sessionId, requestId: 1, method: 'inspect', params: { streamId: 'sds' } }));
        expect(await inspection).toMatchObject({ result: { header: { status: 2 }, records: [{ x: 1, y: 3 }] } });
    });
});

test('packaged worker bounds targets and unsettled viewport work across sessions', async () => {
    await withViewportFixture(`exports.openSource = () => {
        const released = Promise.withResolvers();
        const started = Promise.withResolvers();
        let snapshotCount = 0;
        const methods = ['readStarted', 'snapshotCount', 'unblock'];
        return {
            catalogue: () => ({ sourceId: 'limit-fixture', unit: 's', signals: [], rangeScopes: [{ id: 1 }] }),
            publicMethods: methods,
            viewerMethods: methods,
            readStarted: () => started.promise,
            snapshotCount: () => snapshotCount,
            unblock() { released.resolve(); return true; },
            snapshot() {
                ++snapshotCount;
                return { async ranges() { started.resolve(true); await released.promise; return []; } };
            },
        };
    };`, async (socket, viewport, sessionId, connect) => {
        const send = (ws: WebSocket, message: object) => ws.send(JSON.stringify(message));
        const wait = (ws: WebSocket, id: number) => waitForFrame(ws, frame => field(frame, 'requestId') === id);
        async function fill(ws: WebSocket, request: typeof viewport) {
            for (let id = 1; id <= 8; ++id) { send(ws, request(id)); }
            const rejected = wait(ws, 9);
            send(ws, request(9));
            expect(await rejected).toMatchObject({ type: 'viewportError', kind: 'request', targetId: 0, code: 'readFailed' });
        }
        const traces = [{ traceId: 1, signalId: 'unknown' }];
        const ranges = Array.from({ length: 512 }, (_, i) => i + 2);
        const tooWide = wait(socket, 10);
        send(socket, { ...viewport(10), traces, rangeScopeIds: ranges });
        expect(await tooWide).toMatchObject({ type: 'viewportError', kind: 'request', targetId: 0, code: 'invalidRequest',
            message: expect.stringContaining('512') });
        const edge = waitForFrame(socket, frame => field(frame, 'requestId') === 11 && field(frame, 'targetId') === 512);
        send(socket, { ...viewport(11), traces, rangeScopeIds: ranges.slice(0, -1) });
        expect(await edge).toMatchObject({ type: 'viewportError', kind: 'ranges', code: 'unknownTarget' });
        const sessions = await Promise.all(Array.from({ length: 5 }, () => connect()));
        for (const client of sessions.slice(0, 4)) { await fill(client.socket, client.viewport); }
        const first = sessions[0];
        const started = wait(socket, 13);
        send(socket, { type: 'call', sessionId, requestId: 13, method: 'readStarted' });
        expect(await started).toMatchObject({ result: true });
        send(first.socket, { type: 'viewportCancel', version: '1.0', sessionId: first.sessionId, requestId: 1, viewportRevision: 1 });
        const cancelledStillCounts = wait(first.socket, 10);
        send(first.socket, first.viewport(10));
        expect(await cancelledStillCounts).toMatchObject({ type: 'viewportError', kind: 'request', targetId: 0, code: 'readFailed' });
        const extra = sessions[4];
        const busy = wait(extra.socket, 1);
        send(extra.socket, extra.viewport(1));
        expect(await busy).toMatchObject({ type: 'viewportError', kind: 'request', targetId: 0, code: 'readFailed' });
        const acquired = wait(socket, 14);
        send(socket, { type: 'call', sessionId, requestId: 14, method: 'snapshotCount' });
        expect(await acquired).toMatchObject({ result: 33 });
        const drained = waitForFrame(first.socket, frame => frame instanceof ArrayBuffer);
        const unblocked = wait(socket, 12);
        send(socket, { type: 'call', sessionId, requestId: 12, method: 'unblock' });
        expect(await unblocked).toMatchObject({ result: true });
        expect(await drained).toBeInstanceOf(ArrayBuffer);
        const recovered = waitForFrame(extra.socket, frame => frame instanceof ArrayBuffer || field(frame, 'requestId') === 2);
        send(extra.socket, extra.viewport(2));
        expect(await recovered).toBeInstanceOf(ArrayBuffer);
    });
});

test('packaged worker reserves 1024 viewport targets across sessions through snapshot cleanup', async () => {
    await withViewportFixture(`exports.openSource = () => {
        const reads = Promise.withResolvers();
        const cleanup = Promise.withResolvers();
        const cleaning = Promise.withResolvers();
        const started = Promise.withResolvers();
        const methods = ['waitForReads', 'finishReads', 'finishCleanup', 'snapshotCount'];
        let snapshots = 0;
        let reading = 0;
        return {
            catalogue: () => ({ sourceId: 'target-limit', unit: 's', signals: [],
                rangeScopes: Array.from({ length: 512 }, (_, i) => ({ id: i + 1 })) }),
            publicMethods: methods,
            viewerMethods: methods,
            waitForReads: () => started.promise,
            finishReads() { reads.resolve(); return cleaning.promise; },
            async finishCleanup() {
                cleanup.resolve();
                await new Promise(resolve => setImmediate(resolve));
                return true;
            },
            snapshotCount: () => snapshots,
            snapshot() {
                ++snapshots;
                return {
                    async ranges() { if (++reading === 16) started.resolve(true); await reads.promise; return []; },
                    async release() { cleaning.resolve(true); await cleanup.promise; },
                };
            },
        };
    };`, async (socket, viewport, sessionId, connect) => {
        const peers = await Promise.all([connect(), connect()]);
        const rangeScopeIds = Array.from({ length: 512 }, (_, i) => i + 1);
        let requestId = 0;
        async function call(method: string, result: number | boolean) {
            const id = ++requestId;
            const reply = waitForFrame(socket, frame => field(frame, 'requestId') === id);
            socket.send(JSON.stringify({ type: 'call', sessionId, requestId: id, method }));
            expect(await reply).toMatchObject({ type: 'result', result });
        }
        for (const peer of peers) { peer.socket.send(JSON.stringify({ ...peer.viewport(1), rangeScopeIds })); }
        await call('waitForReads', true);
        async function expectBusy() {
            const id = ++requestId;
            const reply = waitForFrame(socket, frame => frame instanceof ArrayBuffer || field(frame, 'requestId') === id);
            socket.send(JSON.stringify(viewport(id)));
            expect(await reply).toMatchObject({ type: 'viewportError', kind: 'request', targetId: 0, code: 'readFailed',
                message: expect.stringContaining('1024') });
        }
        await expectBusy();
        for (const peer of peers) {
            peer.socket.send(JSON.stringify({ type: 'viewportCancel', version: '1.0', sessionId: peer.sessionId,
                requestId: 1, viewportRevision: 1 }));
            const reply = waitForFrame(peer.socket, frame => field(frame, 'requestId') === 2);
            peer.socket.send(JSON.stringify({ type: 'call', sessionId: peer.sessionId, requestId: 2, method: 'snapshotCount' }));
            expect(await reply).toMatchObject({ result: 2 });
        }
        await call('finishReads', true);
        await expectBusy();
        await call('snapshotCount', 2);
        await call('finishCleanup', true);
        const retry = ++requestId;
        const reply = waitForFrame(socket, frame => frame instanceof ArrayBuffer || field(frame, 'requestId') === retry);
        socket.send(JSON.stringify(viewport(retry)));
        expect(await reply).toBeInstanceOf(ArrayBuffer);
    });
});

test('packaged worker bounds unsettled viewer calls per session and worker', async () => {
    await withViewportFixture(`exports.openSource = () => {
        const released = Promise.withResolvers();
        let calls = 0;
        return {
            catalogue: () => ({ sourceId: 'call-limit', unit: 's', signals: [], rangeScopes: [{ id: 1 }] }),
            async fit() { ++calls; await released.promise; return calls; },
            ranges() { released.resolve(); return []; },
        };
    };`, async (socket, viewport, sessionId, connect) => {
        const call = (ws: WebSocket, id: unknown, requestId: number) => {
            const result = waitForFrame(ws, frame => field(frame, 'requestId') === requestId);
            ws.send(JSON.stringify({ type: 'call', sessionId: id, requestId, method: 'fit' }));
            return result;
        };
        const sessions = await Promise.all(Array.from({ length: 4 }, () => connect()));
        const active: Promise<unknown[]>[] = [];
        for (const client of sessions) {
            active.push(Promise.all(Array.from({ length: 8 }, (_, i) => call(client.socket, client.sessionId, i + 1))));
            expect(await call(client.socket, client.sessionId, 9)).toMatchObject({ type: 'error', code: 'readFailed',
                message: expect.stringContaining('Too many active viewer calls') });
        }
        const retired = sessions[0];
        const catalogue = waitForFrame(retired.socket, frame => field(frame, 'type') === 'catalogue');
        await retired.assign([]);
        await catalogue;
        expect(await call(socket, sessionId, 1)).toMatchObject({ type: 'error', code: 'readFailed',
            message: expect.stringContaining('Too many active viewer calls') });
        socket.send(JSON.stringify(viewport(2)));
        const [superseded, ...unaffected] = await Promise.all(active);
        for (const result of superseded) {
            expect(result).toMatchObject({ type: 'error', code: 'readFailed', message: 'Viewer selection changed during the request.' });
        }
        for (const result of unaffected.flat()) {
            expect(result).toMatchObject({ type: 'result', result: 32 });
        }
        expect(await call(socket, sessionId, 3)).toMatchObject({ type: 'result', result: 33 });
    });
});

test('oversized packaged RPC response closes only the requesting connection', async () => {
    await withViewportFixture(`exports.openSource = () => ({
        catalogue: () => ({ sourceId: 'response-limit', unit: 's', signals: [], rangeScopes: [{ id: 1 }] }),
        fit: ({ large }) => large ? 'x'.repeat(16 * 1024 * 1024) : 42,
    });`, async (socket, _viewport, sessionId, connect) => {
        const other = await connect();
        const closed = once(socket, 'close');
        socket.send(JSON.stringify({ type: 'call', sessionId, requestId: 1, method: 'fit', params: { large: true } }));
        expect((await closed)[0]).toMatchObject({ code: 1009, reason: 'Viewer message exceeds the response size limit' });

        const result = waitForFrame(other.socket, frame => field(frame, 'requestId') === 1);
        other.socket.send(JSON.stringify({ type: 'call', sessionId: other.sessionId, requestId: 1, method: 'fit', params: {} }));
        expect(await result).toMatchObject({ type: 'result', result: 42 });
    });
});

test('packaged worker bounds pending registrations without interrupting registered sessions', async () => {
    const source = await fixture(record(1000, 3));
    const pending: WebSocket[] = [];
    try {
        const binding = await source.backend.openView();
        for (let i = 0; i < 16; i++) {
            const socket = new WebSocket(binding.url);
            pending.push(socket);
            await once(socket, 'open');
        }
        const excess = new WebSocket(binding.url);
        expect((await once(excess, 'close'))[0].code).toBe(1013);

        const first = pending[0];
        const registered = waitForFrame(first, frame => field(frame, 'type') === 'registered');
        first.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
        const sessionId = field(await registered, 'sessionId');
        const replacement = new WebSocket(binding.url);
        pending.push(replacement);
        await once(replacement, 'open');
        const full = new WebSocket(binding.url);
        expect((await once(full, 'close'))[0].code).toBe(1013);
        const abandoned = pending[1];
        const abandonedClosed = once(abandoned, 'close');
        abandoned.close();
        await abandonedClosed;
        const reused = new WebSocket(binding.url);
        pending.push(reused);
        await once(reused, 'open');
        const deadline = once(reused, 'close');
        const limited = new WebSocket(binding.url);
        expect((await once(limited, 'close'))[0].code).toBe(1013);
        expect((await deadline)[0].code).toBe(1006);
        const afterDeadline = new WebSocket(binding.url);
        pending.push(afterDeadline);
        await once(afterDeadline, 'open');
        const renewed = waitForFrame(afterDeadline, frame => field(frame, 'type') === 'registered');
        const secondBinding = await source.backend.openView();
        afterDeadline.send(JSON.stringify({ type: 'register', version: '1.0', token: secondBinding.token }));
        expect(await renewed).toMatchObject({ type: 'registered' });
        const result = waitForFrame(first, frame => field(frame, 'requestId') === 1);
        first.send(JSON.stringify({ type: 'call', sessionId, requestId: 1, method: 'fit' }));
        expect(await result).toMatchObject({ result: { start: 1, end: 1 } });
    } finally {
        pending.forEach(socket => socket.close());
        await source.backend.dispose();
    }
});

test('packaged worker authorizes bindings and serves SDS RPC and binary ranges', async () => {
    const source = await fixture(Buffer.concat([record(1000, 3), record(2000, 0), record(3000, 7)]));
    try {
        const binding = await source.backend.openView();
        const bad = new WebSocket(binding.url);
        await once(bad, 'open');
        bad.send(JSON.stringify({ type: 'register', version: '1.0', token: 'invalid' }));
        expect((await once(bad, 'close'))[0].code).toBe(1008);

        const socket = new WebSocket(binding.url);
        socket.binaryType = 'arraybuffer';
        await once(socket, 'open');
        const registered = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
        socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token, uiEventVersion: 1, eventFlow: 1 }));
        const hello = await registered;
        const sessionId = field(hello, 'sessionId');
        expect(hello).toMatchObject({
            uiEventVersion: 1, eventFlow: 1,
            catalogue: { unit: 's', origin: 0, range: { start: 1, end: 3 }, signals: [{ id: 'data_size' }] },
        });

        let finishListener!: () => void;
        const listenerDone = new Promise<void>(resolve => { finishListener = resolve; });
        const received = new Promise<unknown[]>(resolve => {
            source.backend.onViewEvent(binding.token, async (name, params) => {
                resolve([name, params]);
                await listenerDone;
            });
        });
        let acknowledged = false;
        const ack = waitForFrame(socket, frame => field(frame, 'type') === 'eventAck').then(frame => {
            acknowledged = true;
            return frame;
        });
        socket.send(JSON.stringify({ type: 'uiEvent', version: '1.0', sessionId, deliveryId: 1, name: 'ready', params: {} }));
        try {
            expect(await received).toEqual(['ready', {}]);
            const outgoing = waitForFrame(socket, frame => field(frame, 'type') === 'uiEvent');
            expect(await source.backend.sendViewEvent(binding.token, 'exportRequest', { format: 'csv' })).toBe(true);
            const event = await outgoing;
            expect(event).toMatchObject({ sessionId, name: 'exportRequest', params: { format: 'csv' } });
            socket.send(JSON.stringify({ type: 'eventAck', version: '1.0', sessionId, deliveryId: field(event, 'deliveryId') }));
            expect(acknowledged).toBe(false);
        } finally { finishListener(); }
        expect(await ack).toMatchObject({ sessionId, deliveryId: 1 });

        let requestId = 0;
        function call(method: string, params: object = {}) {
            const id = ++requestId;
            const result = waitForFrame(socket, frame => field(frame, 'requestId') === id);
            socket.send(JSON.stringify({ type: 'call', sessionId, method, requestId: id, params }));
            return result;
        }
        expect(await call('fit')).toMatchObject({ result: { start: 1, end: 3 } });
        expect(await call('cursor', { signalId: 'data_size', time: 1.5 })).toMatchObject({ result: { time: 1, value: 3 } });
        expect(await call('cursor', { signalId: 'data_size', time: 2.5 })).toMatchObject({ result: { time: 1, timeslot: 1000, value: 3 } });
        expect(await call('inspect', { streamId: 'sds', time: 2.5 })).toMatchObject({ result: { time: 2, timeslot: 2000, size: 0, blockCount: 3, records: [] } });
        expect(await call('navigate', { mode: 'next', time: 1 })).toMatchObject({ result: { time: 2 } });
        expect(await call('cursor', { signalId: 'data_size', time: '1' })).toMatchObject({ type: 'error', code: 'invalidRequest' });
        expect(await call('inspect', { streamId: 'other', time: 1 })).toMatchObject({ type: 'error', code: 'unknownTarget' });

        const binary = (kind: number) => waitForFrame(socket, frame => frame instanceof ArrayBuffer && new DataView(frame).getUint8(10) === kind);
        const graph = binary(1);
        const ranges = binary(2);
        socket.send(JSON.stringify({
            type: 'viewport', version: '1.0', sessionId, sourceId: binding.sourceId, requestId: 100, viewportRevision: 1,
            t0: 1, dt: 1, width: 3, start: 1, end: 4, rangeScopeIds: [1], includeTimeSlots: true,
            traces: [{ traceId: 1, signalId: 'data_size', height: 50, graphType: 1, scale: { mode: 'auto' } }],
        }));
        const graphBlock = Buffer.from(await graph as ArrayBuffer);
        expect(graphBlock.readUInt32LE(16)).toBe(100);
        expect([graphBlock.readDoubleLE(48), graphBlock.readDoubleLE(56)]).toEqual([3, 7]);
        expect([...graphBlock.subarray(64)]).toEqual([1, 0, 0, 128, 3, 0, 255, 143]);
        expect([...Buffer.from(await ranges as ArrayBuffer).subarray(48)]).toEqual([
            2, 0, 3, 0, 1, 1, 0, 1, 0, 23, 2, 0, 2, 0, 23, 3, 0, 3, 0, 23,
        ]);
        const closed = once(socket, 'close');
        await source.backend.closeView(binding.token);
        await closed;
    } finally { await source.dispose(); }
});

test('packaged worker reports truncated recordings rather than publishing a catalogue', async () => {
    const source = await fixture(record(1000, 3).subarray(0, 9));
    try {
        await expect(source.backend.openView()).rejects.toThrow('truncated payload');
    } finally { await source.dispose(); }
});

test('packaged static index accepts 524288 blocks and rejects the next complete block', async () => {
    const source = await fixture(Buffer.alloc(524288 * 8));
    try {
        const binding = await source.backend.openView();
        const socket = new WebSocket(binding.url);
        try {
            await once(socket, 'open');
            const registered = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
            socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
            expect(await registered).toMatchObject({ catalogue: { streams: [{ blockCount: 524288 }] } });
        } finally { socket.close(); }
    } finally { await source.dispose(); }

    const overflow = await fixture(Buffer.alloc(524289 * 8));
    try {
        await expect(overflow.backend.openView()).rejects.toThrow('524288-record limit at byte 4194304');
    } finally { await overflow.dispose(); }
});

async function expectListenerClosed(url: string) {
    const retry = connect({ host: '127.0.0.1', port: Number(new URL(url).port) });
    try {
        await expect(once(retry, 'connect')).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    } finally { retry.destroy(); }
}

test('controller terminates a worker that does not finish session cleanup during shutdown', async () => {
    const adapterPath = test.info().outputPath('stalled-shutdown.cjs');
    await fs.mkdir(path.dirname(adapterPath), { recursive: true });
    await fs.writeFile(adapterPath, `exports.openSource = () => ({
        catalogue: () => ({ sourceId: 'fixture', title: 'Fixture', streams: [], signals: [], tree: [] }),
        fit: (_, { notify }) => notify('fixture-read-started').then(() => new Promise(() => {})),
        closeSession: () => new Promise(() => {}),
    });`);
    const { BackendController }: { BackendController: new (options: { adapterPath: string }) => ReturnType<typeof createSdsBackend> & {
        call(method: 'fit'): Promise<unknown>;
        once(event: 'notification', listener: (name: string) => void): void;
    } } =
        createRequire(__filename)(path.join(root, 'out', 'system-analyzer', 'backend', 'controller.js'));
    const backend = new BackendController({ adapterPath });
    try {
        const binding = await backend.openView();
        const socket = new WebSocket(binding.url);
        await once(socket, 'open');
        const registered = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
        socket.send(JSON.stringify({ type: 'register', version: '1.0', sourceId: binding.sourceId, token: binding.token }));
        await registered;
        const closed = once(socket, 'close');
        const reading = new Promise<string>(resolve => backend.once('notification', resolve));
        const pending = backend.call('fit');
        expect(await reading).toBe('fixture-read-started');
        const pendingRejected = expect(pending).rejects.toThrow(/Backend worker exited/);
        const started = performance.now();
        const shutdown = backend.dispose();
        expect(backend.dispose()).toBe(shutdown);
        const timedOut = expect(shutdown).rejects.toThrow(/SDS backend shutdown timed out/);
        await closed;
        await expectListenerClosed(binding.url);
        await timedOut;
        expect(performance.now() - started).toBeLessThan(5000);
        await pendingRejected;
        await expect(backend.openView()).rejects.toThrow(/controller is closed/);
    } finally {
        await backend.dispose().catch(error => {
            if (!(error instanceof Error) || !error.message.startsWith('SDS backend shutdown timed out')) throw error;
        });
    }
});

test('repeated shutdown of live preview workers closes sessions and releases listeners', async () => {
    const contents = record(1000, 3);
    for (let cycle = 0; cycle < 4; cycle++) {
        const source = await fixture(contents, undefined, true, true);
        try {
            const binding = await source.backend.openView();
            const socket = new WebSocket(binding.url);
            await once(socket, 'open');
            const registered = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
            socket.send(JSON.stringify({ type: 'register', version: '1.0', sourceId: binding.sourceId, token: binding.token }));
            await registered;

            const closed = once(socket, 'close');
            await source.backend.dispose();
            await closed;
            await expectListenerClosed(binding.url);
            expect(await fs.readFile(source.file)).toEqual(contents);
        } finally { await source.dispose(); }
    }
});

test('reconnecting an authorized binding retires the old session and revocation prevents reuse', async () => {
    const source = await fixture(record(1000, 3));
    try {
        const binding = await source.backend.openView();
        async function register() {
            const socket = new WebSocket(binding.url);
            await once(socket, 'open');
            const hello = waitForFrame(socket, frame => field(frame, 'type') === 'registered');
            socket.send(JSON.stringify({ type: 'register', version: '1.0', sourceId: binding.sourceId, token: binding.token,
                uiEventVersion: 1, eventFlow: 1 }));
            const registration = await hello;
            expect(registration).toMatchObject({ sourceId: binding.sourceId, uiEventVersion: 1, eventFlow: 1 });
            return { socket, sessionId: field(registration, 'sessionId') };
        }

        const previous = await register();
        const retired = once(previous.socket, 'close');
        const current = await register();
        expect(current.sessionId).not.toBe(previous.sessionId);
        expect((await retired)[0]).toMatchObject({ code: 1000, reason: 'Viewer reconnected' });

        const result = waitForFrame(current.socket, frame => field(frame, 'requestId') === 1);
        current.socket.send(JSON.stringify({ type: 'call', sessionId: previous.sessionId, requestId: 1, method: 'inspect' }));
        current.socket.send(JSON.stringify({ type: 'call', sessionId: current.sessionId, requestId: 1, method: 'fit' }));
        expect(await result).toMatchObject({ type: 'result', sessionId: current.sessionId, result: { start: 1, end: 1 } });

        const closed = once(current.socket, 'close');
        await source.backend.closeView(binding.token);
        expect((await closed)[0]).toMatchObject({ code: 1000, reason: 'Viewer closed' });
        const replay = new WebSocket(binding.url);
        await once(replay, 'open');
        const refused = once(replay, 'close');
        replay.send(JSON.stringify({ type: 'register', version: '1.0', sourceId: binding.sourceId, token: binding.token }));
        expect((await refused)[0]).toMatchObject({ code: 1008 });
    } finally { await source.dispose(); }
});

const camera = record(8, 32 * 16 * 3);
camera.fill(Buffer.from([251, 17, 203]), 8);
const audio = record(10, 12_000 * 8);
const stereo = Buffer.alloc(8);
stereo.writeFloatLE(-0.25, 0);
stereo.writeFloatLE(0.625, 4);
audio.fill(stereo, 8);
const liveTail = record(3000, 7);
for (const scenario of [
    { name: 'standalone', contents: Buffer.concat([record(1000, 3), record(3000, 7)]), metadata: undefined, field: 'data_size', discover: false },
    { name: 'forwarded', contents: Buffer.concat([record(1000, 3), record(3000, 7)]), metadata: undefined, field: 'data_size', discover: false },
    { name: 'live', contents: Buffer.concat([record(1000, 3), liveTail.subarray(0, 4)]), metadata: undefined, field: 'data_size', discover: false },
    { name: 'numeric', contents: Buffer.concat([record(100, 8), record(300, 8)]), metadata: numericMetadata, field: 'reading', discover: false },
    { name: 'camera', contents: Buffer.concat([camera, record(16, 0), record(24, 0)]),
        metadata: 'sds:\n  name: Camera\n  tick-frequency: 8\n  content:\n    - image: {pixel_format: RGB888, width: 32, height: 16}\n',
        field: 'Camera', discover: true },
    { name: 'float audio', contents: audio,
        metadata: pcmMetadata.replace('bit-depth: 8', 'bit-depth: 32').replace('sample-frequency: 10', 'sample-frequency: 48000'),
        field: 'Channel 1', discover: true },
]) {
    test(`packaged System Analyzer UI mounts and reconnects to the ${scenario.name} source`, async ({ page }) => {
        const live = scenario.name === 'live' ? true : undefined;
        const source = await fixture(scenario.contents, scenario.metadata, scenario.discover, live);
        const forwardedSockets = new Set<Socket>();
        let forwarder: ReturnType<typeof createTcpServer> | undefined;
        try {
            const binding = await source.backend.openView();
            let forwardedEndpoint: string | undefined;
            if (scenario.name === 'forwarded') {
                forwarder = createTcpServer(client => {
                    const upstream = connect(Number(new URL(binding.url).port), '127.0.0.1');
                    for (const socket of [client, upstream]) {
                        forwardedSockets.add(socket);
                        socket.on('close', () => forwardedSockets.delete(socket));
                        socket.on('error', () => { client.destroy(); upstream.destroy(); });
                    }
                    client.pipe(upstream).pipe(client);
                });
                forwarder.listen(0, '127.0.0.1');
                await once(forwarder, 'listening');
                const address = forwarder.address();
                if (!address || typeof address === 'string') { throw new Error('Expected a forwarded port'); }
                forwardedEndpoint = `ws://127.0.0.1:${address.port}/viewer?tunnel=ephemeral`;
            }
            const assets = path.join(root, 'out', 'system-analyzer', 'assets');
            const assetNames = new Set(['/viewer.js', '/viewer.css', '/codicons/codicon.css', '/codicons/codicon.ttf']);
            const connections: { requests: string[]; graphTypes: number[]; graphRevisions: number[]; sessionId?: unknown }[] = [];
            const socketErrors: string[] = [];
            const catalogueUpdates: unknown[] = [];
            if (scenario.name === 'float audio') {
                await page.addInitScript(() => {
                    const start = AudioBufferSourceNode.prototype.start;
                    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
                        start.apply(this, args);
                        const buffer = this.buffer;
                        if (buffer) {
                            document.body.dataset.playback = JSON.stringify(Array.from({ length: buffer.numberOfChannels },
                                (_, channel) => buffer.getChannelData(channel)[Math.floor(buffer.length / 2)]));
                        }
                    };
                });
            }
            page.on('websocket', socket => {
                const connection: (typeof connections)[number] = { requests: [], graphTypes: [], graphRevisions: [] };
                connections.push(connection);
                socket.on('socketerror', error => socketErrors.push(error));
                socket.on('framesent', ({ payload }) => {
                    if (typeof payload === 'string') { connection.requests.push(JSON.parse(payload).type); }
                });
                socket.on('framereceived', ({ payload }) => {
                    if (Buffer.isBuffer(payload) && payload.length >= 48 && payload.readUInt8(10) === 1) {
                        connection.graphTypes.push(payload.readUInt16LE(8));
                        connection.graphRevisions.push(payload.readUInt32LE(28));
                    }
                    if (typeof payload === 'string') {
                        const frame: unknown = JSON.parse(payload);
                        if (field(frame, 'type') === 'registered') { connection.sessionId = field(frame, 'sessionId'); }
                        if (field(frame, 'type') === 'catalogue') { catalogueUpdates.push(frame); }
                    }
                });
            });
            // Chromium needs a real loopback document to classify the worker as local, too.
            const restoreState = { version: 1, filePath: source.file, ...(live && { live }) } as const;
            await page.addInitScript(() => {
                Object.defineProperty(window, 'acquireVsCodeApi', { value: () => ({
                    setState: (state: unknown) => { sessionStorage.setItem('preview-state', JSON.stringify(state)); },
                }) });
            });
            const server = createServer((_request, response) => {
                response.setHeader('Content-Type', 'text/html; charset=utf-8');
                response.end(buildSystemAnalyzerHtml(binding, '', "'self'", restoreState, forwardedEndpoint));
            });
            server.listen(0, '127.0.0.1');
            await once(server, 'listening');
            try {
                const address = server.address();
                if (!address || typeof address === 'string') { throw new Error('Expected an HTTP loopback address'); }
                const baseUrl = `http://127.0.0.1:${address.port}`;
                await page.route(`${baseUrl}/**`, async route => {
                    const name = new URL(route.request().url()).pathname;
                    if (name === '/') { await route.continue(); } else if (assetNames.has(name)) { await route.fulfill({ path: path.join(assets, name.slice(1)) }); } else { await route.fulfill({ status: 404 }); }
                });
                await page.goto(baseUrl);
                expect(await page.evaluate(() => sessionStorage.getItem('preview-state'))).toBe(JSON.stringify(restoreState));
                expect(await page.evaluate(async () => {
                    const violation = new Promise<string>(resolve => {
                        document.addEventListener('securitypolicyviolation', event => resolve(event.effectiveDirective), { once: true });
                    });
                    return Promise.race([violation, fetch(location.href).then(() => 'allowed', () => violation)]);
                })).toBe('connect-src');
                async function expectConnected(index: number) {
                    await expect.poll(() => connections[index]).toMatchObject({
                        requests: expect.arrayContaining(['viewport']), graphTypes: expect.arrayContaining([scenario.name === 'camera' ? 4 : 1]), sessionId: expect.any(Number),
                    });
                    await expect(page.locator('.sv-panel-name strong')).toHaveText(scenario.name === 'numeric' ? 'Measurements' :
                        scenario.name === 'camera' ? 'Camera' : path.basename(source.file));
                    await expect(page.locator('.sv-info-row, .sv-config')).toHaveCount(0);
                    await expect(page.getByText(scenario.field, { exact: true }).first()).toBeVisible();
                    return connections[index]?.sessionId;
                }

                const firstSession = await expectConnected(0);
                if (live) {
                    expect(connections[0].graphRevisions).toContain(1);
                    await fs.appendFile(source.file, liveTail.subarray(4));
                    await expect.poll(() => catalogueUpdates).toContainEqual(expect.objectContaining({ dataRevision: 2,
                        catalogue: expect.objectContaining({ range: { start: 1, end: 3 }, streams: [expect.objectContaining({ blockCount: 2 })] }) }));
                    await expect.poll(() => connections[0].graphRevisions).toContain(2);
                } else if (scenario.name === 'float audio') {
                    await page.getByText('Channel 1', { exact: true }).first().click();
                    expect(await source.backend.sendViewEvent(binding.token, 'mediaControl', { streamId: 'unknown', action: 'play', time: 1 })).toBe(false);
                    expect(await source.backend.sendViewEvent(binding.token, 'mediaControl', { streamId: 'sds', action: 'play', time: 1 })).toBe(true);
                    // Web Audio can resample the decoded samples to the output device's rate.
                    await expect.poll(async () => {
                        const playback = await page.locator('body').getAttribute('data-playback');
                        return playback === null ? null : JSON.parse(playback) as number[];
                    }).toEqual([expect.closeTo(-0.25, 4), expect.closeTo(0.625, 4)]);
                } else if (scenario.name === 'camera') {
                    await expect.poll(() => page.locator('canvas').evaluateAll(canvases => canvases.some(canvas => {
                        if (!(canvas instanceof HTMLCanvasElement) || !canvas.width || !canvas.height) { return false; }
                        const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
                        if (!pixels) { return false; }
                        for (let i = 0; i < pixels.length; i += 4) {
                            if (pixels[i] === 251 && pixels[i + 1] === 17 && pixels[i + 2] === 203 && pixels[i + 3] === 255) { return true; }
                        }
                        return false;
                    }))).toBe(true);
                }
                // A second registration retires the browser socket without revoking the binding.
                const replacement = new WebSocket(binding.url);
                try {
                    await once(replacement, 'open');
                    const registered = waitForFrame(replacement, frame => field(frame, 'type') === 'registered');
                    replacement.send(JSON.stringify({ type: 'register', version: '1.0', sourceId: binding.sourceId, token: binding.token }));
                    const otherSession = field(await registered, 'sessionId');
                    const reconnectedSession = await expectConnected(1);
                    expect(reconnectedSession).not.toBe(firstSession);
                    expect(reconnectedSession).not.toBe(otherSession);
                    if (live) { expect(connections[1].graphRevisions).toContain(2); }
                    expect(socketErrors).toEqual([]);
                } finally { replacement.close(); }

                await page.goto('about:blank');
                expect(await fs.readFile(source.file)).toEqual(live ? Buffer.concat([scenario.contents, liveTail.subarray(4)]) : scenario.contents);
                const originalFiles = [path.basename(source.file)];
                if (scenario.metadata !== undefined) {
                    originalFiles.push('fixture.sds.yml');
                    expect(await fs.readFile(path.join(path.dirname(source.file), 'fixture.sds.yml'), 'utf8')).toBe(scenario.metadata);
                }
                expect((await fs.readdir(path.dirname(source.file))).sort()).toEqual(originalFiles);
            } finally {
                await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
            }
        } finally {
            for (const socket of forwardedSockets) { socket.destroy(); }
            if (forwarder) { await new Promise<void>(resolve => forwarder!.close(() => resolve())); }
            await source.dispose();
        }
    });
}
