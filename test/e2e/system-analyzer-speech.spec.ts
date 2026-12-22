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
import fs from 'node:fs';
import { once } from 'node:events';
import { createSdsBackend } from '../../src/backend/systemAnalyzer';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createReportService } from '../../src/backend/reportService';
import { createSpeechFixture, speechIntervals } from '../speechFixture';

const root = path.resolve(__dirname, '../..');

test('D3 A5 audio spans the unlabelled pause between alpha and beta', async ({}, info) => {
    const directory = info.outputPath('speech');
    const { sources: [source], bytes } = createSpeechFixture(directory);
    const metadata = fs.readFileSync(source.metadataPath);
    const backend = createSdsBackend(root, source);
    try {
        const { token } = await backend.openView();
        const audio = await backend.call('media', { streamId: 'sds', action: 'audio', time: 2, end: 3 }, token) as { src: string };
        expect(audio).toMatchObject({ start: 2, end: 3, src: expect.stringMatching(/^data:audio\/wav;base64,/) });
        const wav = Buffer.from(audio.src.split(',')[1], 'base64');
        expect(wav.readUInt32LE(24)).toBe(8);
        expect(wav.readUInt32LE(40)).toBe(16);
        // The fourth sample is the full 125 ms pause. The second word starts at 2.500.
        expect(Array.from({ length: 8 }, (_, i) => wav.readInt16LE(44 + i * 2))).toEqual([0, 100, 200, 0, 300, 400, 500, 0]);
        const capture = await backend.call('exportCapture', {}, token) as { streams: { signals: { samples: unknown[] }[] }[] };
        expect(capture.streams[0].signals).toContainEqual(expect.objectContaining({ samples: speechIntervals }));
    } finally { await backend.dispose(); }
    expect(fs.readFileSync(source.filePath)).toEqual(bytes);
    expect(fs.readFileSync(source.metadataPath)).toEqual(metadata);
});

test('portable HTML renders speech intervals as annotations without source clips or network', async ({ page, context }, info) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-speech-report-'));
    const inputs = path.join(directory, 'inputs'); fs.mkdirSync(inputs);
    const { sources, bytes, metadir } = createSpeechFixture(inputs);
    const output = path.join(directory, 'only.html');
    const errors: string[] = [], external: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^https?:/.test(request.url())) external.push(request.url()); });
    try {
        await createReportService(root).createReport({ recording: sources[0].filePath, output,
            source: { metadir, metadataPath: sources[0].metadataPath } });
        expect(fs.readFileSync(sources[0].filePath)).toEqual(bytes);
        // Remove only the input directory created under this test's mkdtemp root.
        fs.rmSync(inputs, { recursive: true, force: true });
        await context.setOffline(true);
        await page.addInitScript(() => {
            const state = window as unknown as { speechDrawn: string[] };
            state.speechDrawn = [];
            const original = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.fillText = function(text, x, y, maxWidth) {
                state.speechDrawn.push(String(text));
                if (maxWidth === undefined) original.call(this, text, x, y);
                else original.call(this, text, x, y, maxWidth);
            };
        });
        await page.goto(pathToFileURL(output).href);
        await expect(page.locator('#viewer .sv-panel')).toBeVisible();
        await expect(page.locator('#viewer .sv-info-row')).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => (window as unknown as { speechDrawn: string[] }).speechDrawn)).toContain('alpha');
        await expect.poll(() => page.evaluate(() => (window as unknown as { speechDrawn: string[] }).speechDrawn)).toContain('beta');
        await expect(page.getByRole('checkbox', { name: 'Plot Spoken words', exact: true })).toHaveCount(0);
        const embedded = await page.evaluate(() => JSON.parse(document.getElementById('capture')!.textContent!).capture);
        const labels = embedded.catalogue.signals.find((signal: { infoOnly?: boolean }) => signal.infoOnly);
        expect(embedded.streams[0].signals.find((signal: { id: string }) => signal.id === labels.id).samples).toEqual(speechIntervals);
        await page.setViewportSize({ width: 1024, height: 768 });
        const ruler = page.getByLabel('Time ruler');
        for (const time of [2.25, 2.45]) {
            const width = (await ruler.boundingBox())!.width;
            await ruler.click({ position: { x: width * (time - 2) / 1.125, y: 8 } });
            await recordingVisual(page, info, 'V3-offline-' + time);
        }
        await page.getByRole('button', { name: 'First Block' }).click();
        const play = page.getByRole('button', { name: /^Play \/ Pause / });
        await play.click();
        await expect(play.locator('.codicon-debug-pause')).toBeVisible();
        await expect(page.locator('.sv-statistics')).toContainText('slot: 2500');
        await expect(play.locator('.codicon-play')).toBeVisible();
        expect(external).toEqual([]); expect(errors).toEqual([]);
    } finally {
        await page.goto('about:blank');
        // directory is the exact root allocated by mkdtempSync for this test.
        fs.rmSync(directory, { recursive: true, force: true });
    }
});


function receive(socket: WebSocket, matches: (frame: unknown) => boolean): Promise<unknown> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { cleanup(); reject(new Error('Speech viewport timeout')); }, 4000);
        const cleanup = () => { clearTimeout(timer); socket.removeEventListener('message', message); socket.removeEventListener('close', closed); };
        const closed = () => { cleanup(); reject(new Error('Socket closed before speech viewport')); };
        const message = (event: MessageEvent) => {
            const frame: unknown = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
            if (frame && typeof frame === 'object' && 'type' in frame && frame.type === 'error') {
                cleanup(); reject(new Error(JSON.stringify(frame))); return;
            }
            if (matches(frame)) { cleanup(); resolve(frame); }
        };
        socket.addEventListener('message', message); socket.addEventListener('close', closed);
    });
}

test('packaged backend retains and encodes speech intervals for an audio-only assignment', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-speech-wire-'));
    const { sources } = createSpeechFixture(directory);
    const backend = createSdsBackend(root, sources[0]);
    let socket: WebSocket | undefined;
    try {
        const binding = await backend.openView({ signalIds: ['audio:0'] });
        socket = new WebSocket(binding.url); socket.binaryType = 'arraybuffer';
        await once(socket, 'open');
        const registration = receive(socket, frame => !!frame && typeof frame === 'object' && 'type' in frame && frame.type === 'registered');
        socket.send(JSON.stringify({ type: 'register', version: '1.0', token: binding.token }));
        const hello = await registration as { sessionId: number; catalogue: {
            signals: Array<{ id: string; graphType: number; infoOnly?: boolean }>;
            rangeScopes: Array<{ id: number; blockTimeSlots: boolean }>;
        } };
        const annotation = hello.catalogue.signals.find(signal => signal.infoOnly)!;
        expect(annotation).toMatchObject({ graphType: 3, infoOnly: true });
        expect(hello.catalogue.signals.map(signal => signal.id).sort()).toEqual(['audio:0', annotation.id].sort());
        expect(hello.catalogue.rangeScopes[0]).not.toHaveProperty('infoLane');
        expect(hello.catalogue.rangeScopes[0].blockTimeSlots).toBe(true);
        const reply = receive(socket, frame => frame instanceof ArrayBuffer);
        socket.send(JSON.stringify({ type: 'viewport', version: '1.0', sessionId: hello.sessionId,
            sourceId: binding.sourceId, requestId: 1, viewportRevision: 1,
            t0: 2, start: 2, end: 3.125, dt: 0.125, width: 9, rangeScopeIds: [],
            traces: [{ traceId: 1, signalId: annotation.id, graphType: 3, height: 24 }],
        }));
        const binary = Buffer.from(await reply as ArrayBuffer);
        expect(binary.readUInt16LE(8)).toBe(3);
        expect(JSON.parse(binary.subarray(binary.readUInt16LE(4)).toString('utf8'))).toEqual([
            { x: 1, x2: 3, text: 'alpha' }, { x: 4, x2: 7, text: 'beta' },
        ]);
    } finally {
        socket?.close(); await backend.dispose();
        fs.rmSync(directory, { recursive: true, force: true });
    }
});
