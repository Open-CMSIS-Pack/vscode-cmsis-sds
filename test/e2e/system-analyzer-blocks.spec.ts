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

import { recordingVisual } from './recordingVisual';
import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildFrameHtml } from '../../src/viewer/systemAnalyzerHtml';
import { createReportService } from '../../src/backend/reportService';
import { createFileSdsBackend } from '../../src/backend/systemAnalyzer';

const root = path.resolve(__dirname, '../..');

test('the development viewer retains the pinned host API and rejects stale session events', () => {
    const pinned = require('cmsis-timeline-ui');
    const pinnedEvents = require('cmsis-timeline-ui/ui-events');
    const local = process.env.CMSIS_TIMELINE_UI_DIR || path.join(root, '.work/timeline-ui-local');
    const candidatePath = require('node:fs').existsSync(local) ? path.resolve(local) : path.dirname(require.resolve('cmsis-timeline-ui'));
    const candidate = require(candidatePath);
    const events = require(path.join(candidatePath, 'ui-events.js'));
    expect(candidate.GetApiVersion()).toBe(pinned.GetApiVersion());
    for (const key of Object.keys(pinned)) expect(typeof candidate[key]).toBe(typeof pinned[key]);
    expect(events.UI_EVENT_VERSION).toBe(pinnedEvents.UI_EVENT_VERSION);
    expect(events.EVENT_FLOW_VERSION).toBe(pinnedEvents.EVENT_FLOW_VERSION);
    for (const [producer, consumer] of [[pinnedEvents, events], [events, pinnedEvents]]) {
        const choices = producer.uiEvent(3, 'panelChoices', { streams: { sds: true }, signals: { reading: false } });
        expect(consumer.validEvent(choices, 3, 'toWorker')).toBe(true);
        expect(consumer.validEvent(choices, 4, 'toWorker')).toBe(false);
        const request = producer.uiEvent(3, 'exportRequest', { format: 'html' });
        expect(consumer.validEvent(request, 3, 'toGui')).toBe(true);
        expect(consumer.validEvent(request, 3, 'toWorker')).toBe(false);
    }
});

function block(tick: number, value: number) {
    const bytes = Buffer.alloc(10);
    bytes.writeUInt32LE(tick);
    bytes.writeUInt32LE(2, 4);
    bytes.writeUInt16LE(value, 8);
    return bytes;
}

async function probe(directory: string) {
    await fs.mkdir(directory, { recursive: true });
    const recording = path.join(directory, 'probe.1.sds');
    await fs.writeFile(recording, Buffer.concat([block(10, 3), block(14, 9)]));
    await fs.writeFile(path.join(directory, 'probe.sds.yml'),
        'sds:\n  name: probe\n  tick-frequency: 1000\n  sample-frequency: 1000\n  content: [{value: reading, type: uint16_t}]\n');
    return recording;
}

test('D1 A2 static inspection steps from the previous block to the next and back', async ({}, info) => {
    const directory = info.outputPath('static');
    const recording = await probe(directory);
    const metadata = path.join(directory, 'probe.sds.yml');
    const original = await fs.readFile(metadata);
    const backend = createFileSdsBackend(root, recording);
    try {
        const { token } = await backend.openView();
        const inspect = (time: number) => backend.call('inspect', { streamId: 'sds', time }, token);
        const first = { timeslot: 10, size: 2, records: [{ reading: 3 }] };
        await expect(inspect(0.013)).resolves.toMatchObject(first);
        const next = await backend.call('navigate', { time: 0.013, mode: 'next' }, token) as { time: number };
        expect(next.time).toBe(0.014);
        await expect(inspect(next.time)).resolves.toMatchObject({ timeslot: 14, size: 2, records: [{ reading: 9 }] });
        const previous = await backend.call('navigate', { time: next.time, mode: 'previous' }, token) as { time: number };
        expect(previous.time).toBe(0.010);
        await expect(inspect(previous.time)).resolves.toMatchObject(first);
    } finally { await backend.dispose(); }
    expect(await fs.readFile(recording)).toEqual(Buffer.concat([block(10, 3), block(14, 9)]));
    expect(await fs.readFile(metadata)).toEqual(original);
});

for (const finish of ['complete', 'truncated']) {
    test('D5 A4 pending payload remains invisible until ' + finish, async ({}, info) => {
        const directory = info.outputPath('live');
        const recording = await probe(directory);
        const metadata = path.join(directory, 'probe.sds.yml');
        const original = await fs.readFile(metadata);
        const backend = createFileSdsBackend(root, recording, { live: true });
        const append = block(18, 12);
        try {
            const { token } = await backend.openView();
            const inspect = (time: number) => backend.call('inspect', { streamId: 'sds', time }, token);
            await fs.appendFile(recording, append.subarray(0, 9));
            // Wait for the reader to observe the partial block before testing that it is withheld.
            await expect.poll(() => backend.getCatalogue(token)).toMatchObject({
                diagnostics: [{ severity: 'info', byteOffset: 20, timeslot: 18 }],
            });
            await expect(inspect(0.010)).resolves.toMatchObject({ timeslot: 10, records: [{ reading: 3 }] });
            await expect(inspect(0.018)).resolves.toMatchObject({ timeslot: 14, records: [{ reading: 9 }] });
            await expect(backend.call('navigate', { time: 0.014, mode: 'next' }, token)).resolves.toBeNull();
            if (finish === 'complete') {
                await fs.appendFile(recording, append.subarray(9));
                await expect.poll(() => inspect(0.018)).toMatchObject({
                    time: 0.018, timeslot: 18, blockCount: 3, size: 2, records: [{ reading: 12 }],
                });
                await backend.finalizeSource();
                const capture = await backend.call('exportCapture', {}, token);
                expect(capture).toMatchObject({ streams: [{ blocks: [
                    { timeslot: 10 }, { timeslot: 14 }, { timeslot: 18, records: [{ reading: 12 }] },
                ] }] });
            } else {
                await expect(backend.finalizeSource()).rejects.toThrow(/finalized.*incomplete trailing block/);
                await expect(backend.getCatalogue(token)).resolves.toMatchObject({
                    diagnostics: [{ severity: 'error', byteOffset: 20, timeslot: 18 }],
                });
            }
        } finally { await backend.dispose(); }
        const tail = finish === 'complete' ? append : append.subarray(0, 9);
        expect(await fs.readFile(recording)).toEqual(Buffer.concat([block(10, 3), block(14, 9), tail]));
        expect(await fs.readFile(metadata)).toEqual(original);
    });
}

test('D1 D5 inspect previous block and expose only a completed live append', async ({}, info) => {
    const recording = await probe(info.outputPath('live'));
    const backend = createFileSdsBackend(root, recording, { live: true });
    try {
        const { token } = await backend.openView();
        const inspect = (time: number) => backend.call('inspect', { streamId: 'sds', time }, token);
        await expect(inspect(0.013)).resolves.toMatchObject({ timeslot: 10, blockNumber: 1, size: 2, records: [{ reading: 3 }] });
        await expect(backend.call('navigate', { time: 0.013, mode: 'next' }, token)).resolves.toEqual({ time: 0.014 });
        await expect(backend.call('navigate', { time: 0.014, mode: 'previous' }, token)).resolves.toEqual({ time: 0.010 });
        const append = block(18, 12);
        await fs.appendFile(recording, append.subarray(0, 9));
        await expect(inspect(0.018)).resolves.toMatchObject({ timeslot: 14, records: [{ reading: 9 }] });
        await fs.appendFile(recording, append.subarray(9));
        await expect.poll(() => inspect(0.018)).toMatchObject({ timeslot: 18, blockNumber: 3, records: [{ reading: 12 }] });
    } finally { await backend.dispose(); }
});

test('no selection and a selectable zero-byte block produce no diagnostics', async ({}, info) => {
    const directory = info.outputPath('empty-block');
    const file = await probe(directory);
    const empty = Buffer.alloc(8);
    empty.writeUInt32LE(18);
    await fs.appendFile(file, empty);
    const backend = createFileSdsBackend(root, file, { preview: true });
    try {
        const { token } = await backend.openView();
        await expect(backend.call('inspect', { streamId: 'sds', time: 0 }, token)).resolves.toBeNull();
        await expect(backend.call('inspect', { streamId: 'sds', time: 0.018 }, token)).resolves.toMatchObject({
            timeslot: 18, size: 0, blockNumber: 3,
        });
        const catalogue = await backend.getCatalogue(token) as { streams: Array<{ diagnostics?: unknown[] }> };
        expect(catalogue.streams[0].diagnostics ?? []).toEqual([]);
    } finally { await backend.dispose(); }
});

test('V2 offline tag lanes align with D1 and block commands preserve selection on hover', async ({ page, context }, info) => {
    const directory = info.outputPath('inputs'), recording = await probe(directory);
    const output = info.outputPath('probe.html');
    await fs.writeFile(path.join(directory, '1.sds-tag.yml'), 'sds-tag: {tags: []}');
    await fs.writeFile(path.join(directory, 'probe.1.sds-tag.yml'),
        'sds-tag: {tags: [{value: start, timeslot: 10}, {value: active, timeslot: 10, end-timeslot: 14}]}');
    await createReportService(root).createReport({ recording, output });
    await fs.rm(directory, { recursive: true });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await context.setOffline(true);
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(pathToFileURL(output).href);
    const stats = page.locator('.sv-statistics');
    await expect(stats).toContainText('slot: 10 block: 1 of 2 block-size: 2 bytes');
    await expect(page.getByLabel('Global tags')).toBeVisible();
    await expect(page.locator('.codicon-warning, .codicon-error')).toHaveCount(0);
    await expect(page.getByLabel('Stream tags')).toBeVisible();
    const commands = page.getByRole('toolbar').getByRole('button');
    expect(await commands.evaluateAll(items => items.map(b => b.getAttribute('aria-label')))).toEqual([
        'Zoom In', 'Zoom Out', 'Zoom to Fit', 'First Block', 'Previous Block', 'Next Block', 'Last Block',
    ]);
    await page.getByRole('button', { name: 'Last Block' }).click();
    await expect(stats).toContainText('slot: 14 block: 2');
    await page.getByLabel('Stream tags').hover({ position: { x: 10, y: 8 } });
    await expect(stats).toContainText('slot: 14 block: 2');
    await page.getByRole('button', { name: 'First Block' }).click();
    await expect(stats).toContainText('slot: 10 block: 1');
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => page.getByLabel('Stream tags').evaluate((canvas: HTMLCanvasElement) => {
        const ctx = canvas.getContext('2d')!;
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data.filter((value, i) => i % 4 === 3 && value > 0).length;
    })).toBeGreaterThan(1000);
    expect(errors).toEqual([]);
    await recordingVisual(page, info, 'V2');
    await page.getByRole('button', { name: 'Next Block' }).click();
    await expect(stats).toContainText('slot: 14 block: 2');
    await page.getByRole('button', { name: 'Previous Block' }).click();
    await expect(stats).toContainText('slot: 10 block: 1');
});

test('D10 inspect all numeric records without duplicating the first or dropping unchecked values', async ({ page }, info) => {
    const dir = info.outputPath('large');
    const recording = await probe(dir), output = info.outputPath('large.html');
    const bytes = Buffer.alloc(8 + 300 * 2);
    bytes.writeUInt32LE(600, 4);
    for (let i = 0; i < 300; i++) bytes.writeUInt16LE(i + 1, 8 + 2 * i);
    await fs.writeFile(recording, bytes);
    await createReportService(root).createReport({ recording, output });
    await page.goto(pathToFileURL(output).href);
    const checkbox = page.getByRole('checkbox', { name: 'Plot reading' });
    await checkbox.uncheck();
    await expect(checkbox).not.toBeChecked();
    const records = page.locator('.sv-records');
    await expect(records.getByRole('cell', { name: '1', exact: true })).toBeVisible();
    await records.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(records.getByRole('cell', { name: '300', exact: true })).toBeVisible();
    await expect(page.locator('.sv-xy-lane')).toHaveCount(0);
});

test('the floating image keeps native dimensions, scrolls and clears gaps under VS Code styling', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    const src = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 2048;
        canvas.height = 640;
        return canvas.toDataURL();
    });
    // VS Code injects a responsive image rule into each webview before the document styles.
    await page.setContent(buildFrameHtml(src).replace('<head>', '<head><style>img { max-width: 100% }</style>'));
    const image = page.getByAltText('Selected frame');
    await expect(image).toBeVisible();
    expect(await image.evaluate(el => [el.clientWidth, el.clientHeight])).toEqual([2048, 640]);
    expect(await page.evaluate(() => {
        scrollTo(100, 100);
        return [scrollX, scrollY];
    })).toEqual([100, 100]);
    await page.evaluate(() => window.postMessage({ src: null }));
    await expect(image).toBeHidden();
    await page.evaluate(src => window.postMessage({ src }), src);
    await expect(image).toBeVisible();
});

test('V4 and D11 synchronize marker-selected frames across overlapping streams and blank the gap', async ({ page }, info) => {
    const dir = info.outputPath('images'), output = info.outputPath('images.html');
    await fs.mkdir(dir, { recursive: true });
    const streamNames = new Set(['a', 'b']);
    for (const name of streamNames) {
        const bytes = Buffer.alloc(32);
        bytes.writeUInt32LE(name === 'a' ? 0 : 8);
        bytes.writeUInt32LE(24, 4);
        bytes.fill(Buffer.from([250, 10, 20]), 8);
        await fs.writeFile(path.join(dir, name + '.1.sds'), bytes);
        await fs.writeFile(path.join(dir, name + '.sds.yml'),
            'sds:\n  tick-frequency: 8\n  content:\n    - video: {pixel_format: RGB888, width: 2, height: 1, fps: 2, codec: raw}\n');
    }
    await createReportService(root).createReport({ recording: path.join(dir, 'a.1.sds'), output, source: { streamNames } });
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(pathToFileURL(output).href);
    const images = page.locator('.sv-thumb img');
    await expect(images).toHaveCount(2);
    await expect(page.locator('.sv-panel-name strong')).toHaveText(['a', 'b']);
    const ruler = page.getByLabel('Time ruler');
    const width = (await ruler.boundingBox())!.width;
    const seek = (t: number) => ruler.click({ position: { x: width * t / 3, y: 12 } });
    await seek(0.75);
    await expect(images.nth(0)).toBeVisible();
    await expect(images.nth(1)).toBeHidden();
    await expect.poll(() => images.first().evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight, el.clientHeight])).toEqual([2, 1, 70]);
    await recordingVisual(page, info, 'V4');
    await seek(1.25);
    await expect(images.nth(0)).toBeVisible();
    await expect(images.nth(1)).toBeVisible();
    await seek(2.25);
    await expect(images.nth(0)).toBeHidden();
    await expect(images.nth(1)).toBeVisible();

    const play = page.getByRole('button', { name: 'Play / Pause a.1.sds', exact: true });
    const playing = play.locator('.codicon-debug-pause');
    const paused = play.locator('.codicon-play');
    // The marker is past A's end. Playing A must restart at its beginning.
    await play.click();
    await expect(playing).toBeVisible();
    await expect(images.nth(0)).toBeVisible();
    await expect(images.nth(1)).toBeHidden();
    await seek(1.1);
    await expect(images.nth(1)).toBeVisible();
    await expect(playing).toBeVisible();
    await play.click();
    await expect(paused).toBeVisible();
    await seek(0.5);
    await expect(images.nth(1)).toBeHidden();
    await expect(paused).toBeVisible();
    await play.click();
    await expect(playing).toBeVisible();
    await seek(2.25);
    await expect(paused).toBeVisible();
    await expect(images.nth(0)).toBeHidden();
    await expect(images.nth(1)).toBeVisible();
    await seek(1.5);
    await play.click();
    await expect(playing).toBeVisible();
    await expect(paused).toBeVisible();
    await expect(page.locator('.sv-ruler-title')).toHaveText(/Marker 2:0+\s+Cursor/);
});

test('D11 switching audio streams closes the previous output and image playback silences audio', async ({ page }, info) => {
    const dir = info.outputPath('media'), output = info.outputPath('media.html');
    await fs.mkdir(dir, { recursive: true });
    const streamNames = new Set(['left', 'right', 'video']);
    for (const name of streamNames) {
        const video = name === 'video';
        const bytes = Buffer.alloc(8 + (video ? 24 : 4000));
        bytes.writeUInt32LE(name === 'right' ? 500 : 0);
        bytes.writeUInt32LE(bytes.length - 8, 4);
        bytes.fill(video ? 125 : name === 'left' ? 20 : 80, 8);
        await fs.writeFile(path.join(dir, name + '.1.sds'), bytes);
        await fs.writeFile(path.join(dir, name + '.sds.yml'), 'sds:\n  name: ' + name + '\n  sample-frequency: 1000\n  content:\n' +
            (video ? '    - video: {pixel_format: RGB888, width: 2, height: 1, fps: 2, codec: raw}\n' :
                '    - audio: {bit-depth: 16, channels: 1}\n'));
    }
    await createReportService(root).createReport({ recording: path.join(dir, 'left.1.sds'), output, source: { streamNames } });
    await page.addInitScript(() => {
        const contexts: AudioContext[] = [];
        Object.defineProperty(window, 'AudioContext', { value: class extends AudioContext {
            constructor() { super(); contexts.push(this); }
        } });
        Object.defineProperty(window, 'outputs', { get: () => contexts.map(c => c.state) });
    });
    await page.goto(pathToFileURL(output).href);
    const outputs = () => page.evaluate(() => (window as unknown as {outputs: string[]}).outputs);
    const play = (name: string) => page.getByRole('button', { name: 'Play / Pause ' + name, exact: true });
    await play('left').click();
    await expect.poll(outputs).toEqual(['running']);
    await play('right').click();
    await expect.poll(outputs).toEqual(['closed', 'running']);
    await play('video').click();
    await expect.poll(outputs).toEqual(['closed', 'closed']);
    await expect(play('video').locator('.codicon-debug-pause')).toBeVisible();
    await play('video').click();
    await expect(play('video').locator('.codicon-play')).toBeVisible();
});
