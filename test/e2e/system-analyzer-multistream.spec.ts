// generated with AI
import { imagePixels, recordingVisual } from './recordingVisual';
import { test, expect } from '@playwright/test';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sdsProjectSourceOptions } from '../../src/backend/sdsSourceOptions';
import { createFileSdsBackend } from '../../src/backend/systemAnalyzer';
import { createReportService, writeSystemAnalyzerReport, writeSystemAnalyzerTable } from '../../src/backend/reportService';
import { readPresentation } from '../../src/viewer/sdsPresentation';
import { buildSystemAnalyzerHtml } from '../../src/viewer/systemAnalyzerHtml';

const root = path.resolve(__dirname, '../..');
const baseMembers = ['accel.capture.42.p.sds', 'accel.capture.42.sds', 'gyro.capture.42.sds', 'camera.capture.42.p.sds', 'unknown.capture.42.sds'];
const streamNames = new Set(['accel', 'gyro', 'camera', 'unknown']);
function project(directory: string, names = streamNames) {
    return (file: string) => sdsProjectSourceOptions(file, { workdir: directory, streamNames: names });
}
function streamLabels(files: string[]) {
    return [`accel (${files[0]})`, `accel (${files[1]})`, 'gyro', 'camera', 'unknown'];
}
interface Catalogue {
    sourceId: string;
    streams: Array<{ id: string; label: string }>;
    signals: Array<{ id: string; streamId: string; fieldName: string }>;
}
interface Capture {
    catalogue: Catalogue;
    streams: Array<{ id: string; blocks: Array<{ records?: unknown[] }> }>;
}
function block(values: number[]) {
    const bytes = Buffer.alloc(8 + values.length);
    bytes.writeUInt32LE(values.length, 4); bytes.set(values, 8);
    return bytes;
}
async function fixture(directory: string, members = baseMembers) {
    await fs.mkdir(path.join(directory, 'other-directory'), { recursive: true });
    const files = new Map<string, Buffer>();
    for (const [name, values] of [
        [members[0], [11, 12]], [members[1], [31, 32]], [members[2], [21, 22]], [members[3], [77]], [members[4], [1, 2, 3, 4, 5]],
        ['accel.other.42.sds', [99]], ['accel.capture.43.sds', [98]], ['other-directory/outsider.capture.42.sds', [97]],
    ] as Array<[string, number[]]>) {
        const filename = path.join(directory, name), bytes = block(values);
        files.set(filename, bytes); await fs.writeFile(filename, bytes);
    }
    for (const prefix of ['accel', 'gyro']) await fs.writeFile(path.join(directory, prefix + '.sds.yml'),
        'sds:\n  sample-frequency: 2\n  content:\n    - {value: reading, type: uint8_t}\n');
    await fs.writeFile(path.join(directory, 'camera.sds.yml'), 'sds:\n  content:\n    - image: {pixel_format: RAW8, width: 1, height: 1}\n');
    for (const prefix of ['accel', 'gyro', 'camera']) {
        const filename = path.join(directory, prefix + '.sds.yml');
        files.set(filename, await fs.readFile(filename));
    }
    return files;
}
function stream(catalogue: Catalogue, filename: string) {
    const result = catalogue.streams.find(item => item.label === filename);
    expect(result, `Missing stream for ${filename}`).toBeDefined();
    return result!;
}

for (const scenario of [{ selected: 0, label: 'capture.42' }, { selected: 2, label: 'capture.42' }, { selected: 0, label: 'walk.session' }]) {
    const files = baseMembers.map(filename => filename.replace('capture.42', scenario.label));
    const selected = files[scenario.selected], members = streamLabels(files);
    test(`normal open of ${selected} renders and inspects the same mixed recording group`, async ({ page }, info) => {
        test.setTimeout(30000);
        const directory = info.outputPath('recording'), originals = await fixture(directory, files);
        const open = (name: string) => {
            const file = path.join(directory, name);
            return createFileSdsBackend(root, file, project(directory)(file));
        };
        const backend = open(selected);
        const binding = await backend.openView();
        const catalogue = await backend.getCatalogue(binding.token) as Catalogue;
        const peer = open(selected === files[0] ? files[2] : files[0]);
        let html = '';
        const server = createServer((_request, response) => { response.setHeader('Content-Type', 'text/html'); response.end(html); });
        server.listen(0, '127.0.0.1'); await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('No server address');
        const url = `http://127.0.0.1:${address.port}`;
        html = buildSystemAnalyzerHtml(binding, url, url);
        const inspections: string[] = [], errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
            if (typeof payload !== 'string') return;
            const message = JSON.parse(payload);
            if (message.method === 'inspect') inspections.push(message.params.streamId);
        }));
        try {
            expect(catalogue.streams.map(item => item.label).sort()).toEqual([...members].sort());
            expect(new Set(catalogue.signals.map(item => item.id)).size).toBe(catalogue.signals.length);
            expect(catalogue.signals.filter(item => item.fieldName === 'reading')).toHaveLength(3);
            const peerBinding = await peer.openView();
            expect(peerBinding.sourceId).toBe(binding.sourceId);
            expect(await peer.getCatalogue(peerBinding.token)).toEqual(catalogue);
            for (const [filename, values] of [[members[0], [11, 12]], [members[1], [31, 32]], [members[2], [21, 22]]] as Array<[string, number[]]>) {
                expect(await backend.call('inspect', { streamId: stream(catalogue, filename).id, time: 0 }, binding.token))
                    .toMatchObject({ records: values.map(reading => ({ reading })) });
            }
            expect(await backend.call('inspect', { streamId: stream(catalogue, members[4]).id, time: 0 }, binding.token))
                .toMatchObject({ records: [{ data_size: 5 }] });
            expect(await backend.call('media', { streamId: stream(catalogue, members[3]).id, action: 'image', time: 0 }, binding.token))
                .toMatchObject({ width: 1, height: 1, src: expect.stringContaining('data:image/png;base64,') });
            const assets = new Set(['/viewer.js', '/viewer.css', '/codicons/codicon.css', '/codicons/codicon.ttf']);
            await page.route(`${url}/**`, async route => {
                const filename = new URL(route.request().url()).pathname;
                if (filename === '/') await route.continue();
                else if (assets.has(filename)) await route.fulfill({ path: path.join(root, 'out/system-analyzer/assets', filename.slice(1)) });
                else await route.fulfill({ status: 404 });
            });
            await page.goto(url);
            await expect(page.locator('#viewer canvas').first()).toBeVisible();
            for (const filename of members) {
                const item = stream(catalogue, filename);
                const signal = catalogue.signals.find(signal => signal.streamId === item.id)!;
                const lane = filename === members[3] ? page.getByLabel(`${filename} timeline`, { exact: true }) : page.locator(`[data-track="${signal.id}"]`);
                await lane.scrollIntoViewIfNeeded();
                await expect(lane).toBeVisible();
                await lane.click({ position: { x: 20, y: 20 } });
                await expect.poll(() => inspections).toContain(item.id);
            }
            if (scenario.selected === 0 && scenario.label === 'capture.42') {
                await page.getByRole('button', { name: 'Zoom to Fit' }).click();
                await expect(page.getByRole('toolbar')).toHaveCount(1);
                await recordingVisual(page, info, 'V1');
                await recordingVisual(page, info, 'V1', 768);
            }
            const capture = await backend.call('exportCapture', {}, binding.token) as Capture;
            expect(capture.streams.map(item => item.id).sort()).toEqual(catalogue.streams.map(item => item.id).sort());
            const selectedStream = stream(catalogue, members[2]).id;
            const restricted = await backend.call('exportCapture', { streamIds: [selectedStream] }, binding.token) as Capture;
            expect(restricted.streams.map(item => item.id)).toEqual([selectedStream]);
            expect(restricted.streams[0].blocks[0].records).toEqual([{ reading: 21 }, { reading: 22 }]);
            for (const [filename, bytes] of originals) expect(await fs.readFile(filename)).toEqual(bytes);
            expect(errors).toEqual([]);
        } finally {
            await page.goto('about:blank').catch(() => {});
            await peer.dispose(); await backend.dispose();
            await new Promise<void>(resolve => server.close(() => resolve()));
        }
    });
}

test('D9 shows the error before statistics, preserves healthy lanes and keeps warnings separate', async ({ page }, info) => {
    const directory = info.outputPath('diagnostics');
    await fixture(directory);
    const files = baseMembers.map(name => path.join(directory, name));
    await fs.writeFile(path.join(directory, 'gyro.sds.yml'),
        'sds:\n  sample-frequency: 2\n  content:\n    - {value: reading, type: uint32_t}\n');
    const backend = createFileSdsBackend(root, files[2], { ...project(directory)(files[2]), preview: true });
    let html = '';
    const server = createServer((_request, response) => { response.setHeader('Content-Type', 'text/html'); response.end(html); });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    try {
        const binding = await backend.openView();
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('No server address');
        const url = 'http://127.0.0.1:' + address.port;
        const presentation = readPresentation(files, 'sdsio:\n  streams:\n    - {name: accel, hide-values: [absent]}');
        html = buildSystemAnalyzerHtml(binding, url, url, undefined, undefined, [], presentation);
        await page.route(url + '/**', route => {
            const name = new URL(route.request().url()).pathname.slice(1);
            if (!name) return route.continue();
            if (!['viewer.js', 'viewer.css', 'codicons/codicon.css', 'codicons/codicon.ttf'].includes(name)) return route.abort();
            return route.fulfill({ path: path.join(root, 'out/system-analyzer/assets', name) });
        });
        await page.addInitScript(() => {
            Object.assign(window, { acquireVsCodeApi: () => ({ postMessage() {}, setState() {} }) });
        });
        await page.goto(url);
        const error = page.locator('.sv-statistics > .codicon-error:first-child');
        await expect(error).toHaveCount(1);
        await expect(error).toHaveAttribute('title', /gyro\.capture\.42\.sds.*payload.*tick 0.*byte 0.*producer/);
        const warnings = page.locator('.sv-statistics[title*="absent"]');
        await expect(warnings).toHaveCount(2);
        await expect(warnings.locator('.codicon-error')).toHaveCount(0);
        await expect(page.getByRole('cell', { name: '11', exact: true })).toBeVisible();
        await info.attach('V1-stream-error', { body: await page.screenshot(), contentType: 'image/png' });
        await page.locator('.sv-panel').filter({ has: error }).getByRole('button', { name: 'Stream actions' }).click();
        await expect(page.getByText('Recording set', { exact: true })).toBeVisible();
        await expect(page.getByText('Add stream tag file', { exact: true })).toBeVisible();
        await info.attach('V1-heading-menu', { body: await page.screenshot(), contentType: 'image/png' });
    } finally { await backend.dispose(); server.close(); }
});

test('D2 A3 missing explicit metadata isolates one error and preserves the other streams', async ({ page }, info) => {
    const directory = info.outputPath('mixed');
    const originals = await fixture(directory);
    const file = path.join(directory, baseMembers[4]);
    const missing = path.join(directory, 'missing.sds.yml');
    const members = streamLabels(baseMembers);
    for (const explicit of [false, true]) {
        const backend = createFileSdsBackend(root, file, { ...project(directory)(file), ...(explicit && { metadataPath: missing }) });
        try {
            const { token } = await backend.openView();
            const catalogue = await backend.getCatalogue(token) as Catalogue;
            expect(catalogue.streams.map(s => s.label).sort()).toEqual([...members].sort());
            const inspect = (label: string) => backend.call('inspect', { streamId: stream(catalogue, label).id, time: 0 }, token);
            if (explicit) {
                expect(stream(catalogue, 'unknown')).toMatchObject({
                    status: 'error', diagnostics: [{ severity: 'error', message: expect.stringContaining('missing.sds.yml') }],
                });
            } else {
                await expect(inspect('unknown')).resolves.toMatchObject({ records: [{ data_size: 5 }] });
            }
            for (const [index, reading] of [11, 31, 21].entries()) {
                await expect(inspect(members[index])).resolves.toMatchObject({ records: [{ reading }, { reading: reading + 1 }] });
            }
            const camera = await inspect('camera') as { image: unknown };
            expect(await imagePixels(page, camera.image)).toEqual([77, 77, 77, 255]);
        } finally { await backend.dispose(); }
    }
    for (const [filename, bytes] of originals) expect(await fs.readFile(filename)).toEqual(bytes);
});

test('A1a and A1b: the catalogue and export include only the selected recording set', async ({}, info) => {
    const directory = info.outputPath('recording');
    await fixture(directory);
    const configured = project(directory, new Set(['accel', 'gyro', 'camera']));
    const cases = [
        { index: 2, options: configured, expected: streamLabels(baseMembers).slice(0, 4) },
        { index: 4, options: configured, expected: [baseMembers[4]] },
        { index: 2, options: undefined, expected: [baseMembers[2]] },
    ];
    for (const { index, options, expected } of cases) {
        const file = path.join(directory, baseMembers[index]);
        const backend = createFileSdsBackend(root, file, options?.(file));
        try {
            const binding = await backend.openView();
            const catalogue = await backend.getCatalogue(binding.token) as Catalogue;
            expect(catalogue.streams.map(item => item.label).sort()).toEqual([...expected].sort());
            const capture = await backend.call('exportCapture', {}, binding.token) as Capture;
            expect(capture.streams.map(item => item.id).sort()).toEqual(catalogue.streams.map(item => item.id).sort());
        } finally {
            await backend.dispose();
        }
    }
});

test('A8 exports a zoomed selection and restores the hidden gyroscope offline', async ({ page, context }, info) => {
    const directory = info.outputPath('private-inputs'), originals = await fixture(directory);
    const file = path.join(directory, baseMembers[2]);
    const backend = createFileSdsBackend(root, file, project(directory)(file));
    const output = info.outputPath('portable.html');
    try {
        const { token, url } = await backend.openView();
        const capture = await backend.call('exportCapture', {}, token) as Capture;
        const { catalogue } = capture;
        const gyro = stream(catalogue, 'gyro').id;
        const ids = catalogue.signals.filter(s => s.streamId === gyro).map(s => s.id);
        for (const format of ['csv', 'tsv'] as const) {
            const table = info.outputPath('gyro.' + format);
            await writeSystemAnalyzerTable(root, table, capture, format, { signalIds: ids });
        }
        const visibleStreams = catalogue.streams.map(s => s.id).filter(id => id !== gyro);
        await writeSystemAnalyzerReport(root, output, capture, {
            state: { streamIds: visibleStreams, visibleStreams, start: 0.1, end: 0.2, cursor: 0.125, token, endpoint: url },
        });
        const html = await fs.readFile(output, 'utf8');
        expect([token, url, directory].some(secret => html.includes(secret))).toBe(false);
    } finally { await backend.dispose(); }
    for (const [filename, bytes] of originals) { expect(await fs.readFile(filename)).toEqual(bytes); await fs.unlink(filename); }
    for (const format of ['csv', 'tsv']) {
        const rows = (await fs.readFile(info.outputPath('gyro.' + format), 'utf8')).trimEnd().split(/\r?\n/).slice(1);
        expect(rows.map(row => row.split(format === 'csv' ? ',' : '\t')[3])).toEqual(['21', '22']);
    }
    const requests: string[] = [];
    page.on('request', r => { if (/^https?:/.test(r.url())) requests.push(r.url()); });
    await context.setOffline(true);
    await page.goto(pathToFileURL(output).href);
    const names = page.locator('.sv-panel-name strong');
    await expect(names).toHaveCount(4);
    await expect(page.locator('.sv-ruler-title')).toContainText('Marker 0:125');
    await page.getByRole('button', { name: 'Show gyro', exact: true }).click();
    await expect(names).toHaveCount(5);
    const gyro = page.locator('.sv-panel').filter({ has: page.getByText('gyro', { exact: true }) });
    for (const value of ['21', '22']) await expect(gyro.getByRole('cell', { name: value, exact: true })).toBeVisible();
    expect(requests).toEqual([]);
});

test('normal report export retains every grouped stream and renders alone offline', async ({ page, context }, info) => {
    test.setTimeout(30000);
    const members = streamLabels(baseMembers);
    const directory = info.outputPath('recording'), originals = await fixture(directory);
    const output = info.outputPath('unrelated', 'report.html');
    await fs.mkdir(path.dirname(output), { recursive: true });
    await createReportService(root, undefined, project(directory)).createReport({ recording: path.join(directory, baseMembers[2]), output });
    for (const [filename, bytes] of originals) { expect(await fs.readFile(filename)).toEqual(bytes); await fs.unlink(filename); }
    const errors: string[] = [], network: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^https?:/.test(request.url())) network.push(request.url()); });
    await context.setOffline(true);
    await page.goto(pathToFileURL(output).href);
    await expect(page.locator('#viewer canvas').first()).toBeVisible();
    const capture = await page.locator('#capture').evaluate(element => JSON.parse(element.textContent!).capture) as Capture;
    expect(capture.catalogue.streams.map(item => item.label).sort()).toEqual([...members].sort());
    // A8. The portable capture must still contain both readings after the originals are gone.
    const gyroId = stream(capture.catalogue, 'gyro').id;
    const signalIds = capture.catalogue.signals.filter(signal => signal.streamId === gyroId).map(signal => signal.id);
    for (const format of ['csv', 'tsv'] as const) {
        const table = info.outputPath('gyro.' + format);
        await writeSystemAnalyzerTable(root, table, capture, format, { signalIds });
        const rows = (await fs.readFile(table, 'utf8')).trimEnd().split(/\r?\n/).slice(1);
        expect(rows.map(row => row.split(format === 'csv' ? ',' : '\t').slice(0, 4))).toEqual([
            ['0', 'gyro', 'reading', '21'], ['0.5', 'gyro', 'reading', '22'],
        ]);
    }
    for (const filename of members) {
        const item = stream(capture.catalogue, filename), signal = capture.catalogue.signals.find(signal => signal.streamId === item.id)!;
        const lane = filename === members[3] ? page.getByLabel(`${filename} timeline`, { exact: true }) : page.locator(`[data-track="${signal.id}"]`);
        await lane.scrollIntoViewIfNeeded(); await expect(lane).toBeVisible();
        await lane.click({ position: { x: 20, y: 20 } });
        await expect(page.getByRole('status', { includeHidden: true })).not.toContainText(/unknown|unsupported|failed/i);
        await expect(page.locator('.sv-info-row')).toHaveCount(0);
    }
    const responses = await page.evaluate(async (members) => {
        const capture = JSON.parse(document.getElementById('capture')!.textContent!).capture;
        const source = JSON.parse(document.getElementById('backend')!.textContent!);
        const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), worker = new Worker(url);
        let request = 0;
        const receive = (type: string, requestId?: number) => new Promise<Record<string, unknown>>((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('Offline group worker timeout')), 4000);
            const handler = (event: MessageEvent) => {
                if (event.data.type === type && (requestId === undefined || event.data.requestId === requestId)) {
                    clearTimeout(timeout); worker.removeEventListener('message', handler); resolve(event.data);
                }
            };
            worker.addEventListener('message', handler);
        });
        try {
            worker.postMessage({ type: 'init', capture });
            const registered = receive('registered'); worker.postMessage({ type: 'register', version: '1.0' }); await registered;
            const call = async (method: string, filename: string) => {
                const stream = capture.catalogue.streams.find((item: { label: string }) => item.label === filename);
                const id = ++request, result = receive('result', id);
                worker.postMessage({ type: 'call', sessionId: 1, requestId: id, method, params: { streamId: stream.id, action: 'image', time: 0 } });
                const response = await result;
                if (response.error) throw new Error(JSON.stringify(response.error));
                return response.result;
            };
            return { partial: await call('inspect', members[0]), plain: await call('inspect', members[1]), gyro: await call('inspect', members[2]),
                camera: await call('media', members[3]), unknown: await call('inspect', members[4]) };
        } finally { worker.terminate(); URL.revokeObjectURL(url); }
    }, members);
    expect(responses.partial).toMatchObject({ records: [{ reading: 11 }, { reading: 12 }] });
    expect(responses.plain).toMatchObject({ records: [{ reading: 31 }, { reading: 32 }] });
    expect(responses.gyro).toMatchObject({ records: [{ reading: 21 }, { reading: 22 }] });
    expect(responses.camera).toMatchObject({ width: 1, height: 1, src: expect.stringContaining('data:image/png;base64,') });
    expect(responses.unknown).toMatchObject({ records: [{ data_size: 5 }] });
    expect(network).toEqual([]); expect(errors).toEqual([]);
});
