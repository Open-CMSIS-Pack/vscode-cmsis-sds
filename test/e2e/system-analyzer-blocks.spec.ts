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

import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createReportService } from '../../src/backend/reportService';
import { createFileSdsBackend } from '../../src/backend/systemAnalyzer';

const root = path.resolve(__dirname, '../..');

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
    await page.screenshot({ path: info.outputPath('V2.png') });
    await page.getByRole('button', { name: 'Next Block' }).click();
    await expect(stats).toContainText('slot: 14 block: 2');
    await page.getByRole('button', { name: 'Previous Block' }).click();
    await expect(stats).toContainText('slot: 10 block: 1');
});
