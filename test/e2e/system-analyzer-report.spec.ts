// generated with AI
import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createReportService, writeSystemAnalyzerReport, writeSystemAnalyzerTable } from '../../src/backend/reportService';

const root = path.resolve(__dirname, '../..');
function block(tick: number, data: number[]) {
    const bytes = Buffer.alloc(8 + data.length);
    bytes.writeUInt32LE(tick); bytes.writeUInt32LE(data.length, 4); bytes.set(data, 8);
    return bytes;
}

for (const kind of ['numeric', 'image', 'audio']) {
    test(`portable ${kind} report opens alone offline with exact data and gap semantics`, async ({ page, context }) => {
        const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sds-report-'));
        const recording = path.join(directory, 'source.0.sds');
        const output = path.join(directory, 'report.html');
        const copied = path.join(directory, 'unrelated', 'only.html');
        const metadata = kind === 'numeric' ? 'sds:\n  sample-frequency: 10\n  content:\n    - {value: reading, type: uint8_t}\n' : kind === 'image'
            ? 'sds:\n  content:\n    - image: {pixel_format: RAW8, width: 2, height: 1}\n'
            : 'sds:\n  sample-frequency: 10\n  content:\n    - audio: {bit-depth: 8, channels: 1}\n';
        const bytes = Buffer.concat([block(1000, [12, 240]), block(2000, []), block(3000, [30, 60])]);
        const errors: string[] = [], external: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('request', request => { if (/^https?:/.test(request.url())) external.push(request.url()); });
        try {
            await fs.writeFile(recording, bytes);
            await fs.writeFile(path.join(directory, 'source.sds.yml'), metadata);
            await createReportService(root).createReport({ recording, output,
                narrative: 'Measured E1. Source S1. <script>window.injected=true</script>',
                sourceReferences: [{ file: 'source.c', line: 7, excerpt: '<script>not executable</script>' }],
            });
            expect(await fs.readFile(recording)).toEqual(bytes);
            await fs.mkdir(path.dirname(copied));
            await fs.copyFile(output, copied);
            await fs.unlink(recording);
            await fs.unlink(path.join(directory, 'source.sds.yml'));
            await fs.unlink(output);
            await context.setOffline(true);
            await page.goto(pathToFileURL(copied).href);
            await expect(page).toHaveTitle(/^System Analyzer \u00b7 /);
            await expect(page.locator('#viewer canvas').first()).toBeVisible();
            await expect(page.locator('#analysis')).toContainText('<script>window.injected=true</script>');
            await expect(page.locator('#S1')).toContainText('<script>not executable</script>');
            if (kind === 'numeric') {
                await page.locator('#analysis a[href="#S1"]').click();
                await expect(page.locator('#S1')).toBeInViewport();
                await page.locator('#analysis a[href="#E1"]').click();
                await page.locator('#E1 button').last().click();
                await expect(page.locator('.sv-ruler-title')).toContainText('Marker 1:100');
            }
            const responses = await page.evaluate(async (kind) => {
                const embedded = JSON.parse(document.getElementById('capture')!.textContent!);
                const source = JSON.parse(document.getElementById('backend')!.textContent!);
                const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
                const worker = new Worker(url);
                let request = 0;
                const receive = (type: string, id?: number) => new Promise<Record<string, unknown>>((resolve, reject) => {
                    const timeout = setTimeout(() => reject(new Error('Offline worker timeout')), 4000);
                    const handler = (event: MessageEvent) => {
                        if (event.data.type === type && (id === undefined || event.data.requestId === id)) {
                            clearTimeout(timeout); worker.removeEventListener('message', handler); resolve(event.data);
                        }
                    };
                    worker.addEventListener('message', handler);
                });
                try {
                    worker.postMessage({ type: 'init', capture: embedded.capture });
                    const registered = receive('registered');
                    worker.postMessage({ type: 'register', version: '1.0' });
                    await registered;
                    const call = async (method: string, params: unknown) => {
                        const id = ++request, result = receive('result', id);
                        worker.postMessage({ type: 'call', sessionId: 1, requestId: id, method, params });
                        return (await result).result;
                    };
                    return { gap: kind === 'image' ? await call('media', { streamId: 'sds', action: 'image', time: 2.5 }) :
                        await call('cursor', { signalId: kind === 'audio' ? 'audio:0' : 'content:reading', time: 2.5 }),
                    block: await call('inspect', { streamId: 'sds', time: 1, includeImage: false }),
                    media: kind === 'numeric' ? null : await call('media', { streamId: 'sds', action: kind, time: 1, end: 1.2 }),
                    capture: embedded.capture, injected: 'injected' in window };
                } finally { worker.terminate(); URL.revokeObjectURL(url); }
            }, kind);
            if (kind === 'numeric') {
                expect(responses.gap).toMatchObject({ time: 1.1, timeslot: 1000, value: 240 });
            } else {
                expect(responses.gap).toBeNull();
            }
            expect(responses.block).toMatchObject({ size: 2, timeslot: 1000, blockCount: 3 });
            expect(responses.capture).toMatchObject({ unit: 's', sdsProfile: 'local-v1' });
            if (kind === 'numeric') expect(responses.block).toMatchObject({ records: [{ reading: 12 }, { reading: 240 }] });
            if (kind === 'audio') {
                const media = responses.media as { src: string };
                const wav = Buffer.from(media.src.split(',')[1], 'base64');
                expect(wav.subarray(44, 46)).toEqual(Buffer.from([12, 240]));
            }
            if (kind === 'image') expect(responses.media).toMatchObject({ width: 2, height: 1, src: expect.stringContaining('data:image/png;base64,') });
            expect(responses.injected).toBe(false);
            expect(external).toEqual([]);
            expect(errors).toEqual([]);
        } finally {
            await page.goto('about:blank');
            await fs.rm(directory, { recursive: true, force: true });
        }
    });
}

test('report cancellation and invalid references preserve an existing destination', async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sds-report-cancel-'));
    try {
        const recording = path.join(directory, 'source.0.sds'), output = path.join(directory, 'report.html');
        await fs.writeFile(recording, block(1000, [4]));
        await fs.writeFile(output, 'existing report');
        const service = createReportService(root), abort = new AbortController();
        abort.abort();
        await expect(service.createReport({ recording, output, signal: abort.signal })).rejects.toThrow();
        await expect(service.createReport({ recording, output, sourceReferences: [{ file: 'source.c', line: 0, excerpt: 'bad' }] })).rejects.toThrow(/references/);
        expect(await fs.readFile(output, 'utf8')).toBe('existing report');
        expect((await fs.readdir(directory)).sort()).toEqual(['report.html', 'source.0.sds']);
    } finally { await fs.rm(directory, { recursive: true, force: true }); }
});

test('failed and cancelled exports leave no temporary or partial files', async ({}, info) => {
    const dir = info.outputPath('exports');
    await fs.mkdir(dir);
    const recording = path.join(dir, 'truncated.1.sds');
    await fs.writeFile(recording, block(0, [1, 2]).subarray(0, 9));
    for (const format of ['html', 'analysis', 'csv', 'tsv'] as const) {
        const table = format === 'csv' || format === 'tsv';
        const output = path.join(dir, format + (table ? '.' + format : '.html'));
        const controller = new AbortController();
        const options = { signal: controller.signal, ...(format === 'analysis' && { narrative: 'Evidence E1' }) };
        const write = (capture: unknown) => format === 'csv' || format === 'tsv' ?
            writeSystemAnalyzerTable(root, output, capture, format, {}, controller.signal) :
            writeSystemAnalyzerReport(root, output, capture, options);
        await fs.writeFile(output, 'previous');
        const before = (await fs.readdir(dir)).sort();
        if (!table) await expect(createReportService(root).createReport({ recording, output, ...options })).rejects.toThrow(/truncated/);
        await expect(write({ streams: null })).rejects.toThrow();
        // Interrupt serialization after two batches, or during evidence collection for analysis.
        const samples = Array.from({ length: 2050 }, (_, time) => ({ time, value: time }));
        Object.defineProperty(samples[2048], 'value', { enumerable: true, get() { controller.abort(); return 2048; } });
        const capture = { label: 'cancel', streams: [{ label: 'test', signals: [{ id: 'x', label: 'x', samples }] }] };
        await expect(write(capture)).rejects.toThrow();
        expect(controller.signal.aborted).toBe(true);
        expect(await fs.readFile(output, 'utf8')).toBe('previous');
        expect((await fs.readdir(dir)).sort()).toEqual(before);
        // Force publication to fail after a complete temporary write.
        await fs.unlink(output);
        await fs.mkdir(output);
        const valid = { streams: [{ label: 'test', signals: [{ id: 'x', label: 'x', samples: [{ time: 0, value: 2 }] }] }] };
        if (format === 'csv' || format === 'tsv') {
            await expect(writeSystemAnalyzerTable(root, output, valid, format, {})).rejects.toThrow();
        } else {
            await expect(writeSystemAnalyzerReport(root, output, valid, options.narrative ? { narrative: options.narrative } : {})).rejects.toThrow();
        }
        expect((await fs.readdir(dir)).sort()).toEqual(before);
        expect(await fs.readdir(output)).toEqual([]);
    }
});

test('CSV and TSV exports use the selected channel and visible time interval', async ({}, info) => {
    const directory = info.outputPath('tables');
    await fs.mkdir(directory, { recursive: true });
    const samples = [{ time: 0, value: 3 }, { time: 1, value: 42 }];
    const capture = { unit: 's', streams: ['camera', 'sensor'].map(label => ({ label,
        signals: [{ id: label + ':reading', label: 'reading', unit: 'm', samples }] })) };
    for (const format of ['csv', 'tsv'] as const) {
        const output = path.join(directory, 'selected.' + format);
        await writeSystemAnalyzerTable(root, output, capture, format, { signalIds: ['sensor:reading'], start: 1, end: 2 });
        const delimiter = format === 'csv' ? ',' : '\t';
        expect((await fs.readFile(output, 'utf8')).trimEnd().split('\r\n')).toEqual([
            ['Wall clock (s)', 'Stream', 'Signal', 'Value', 'Unit'].join(delimiter),
            ['1', 'sensor', 'reading', '42', 'm'].join(delimiter),
        ]);
    }
});
