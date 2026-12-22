// generated with AI
import { imagePixels } from './recordingVisual';
import { test, expect } from '@playwright/test';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { createFileSdsBackend } from '../../src/backend/systemAnalyzer';

const root = path.resolve(__dirname, '../..');

// This suite exercises the unchanged supplied package. Paging, rich stream diagnostics,
// in-panel hosted focus/media and playback-bound extension are tracked as upstream gaps.
for (const scenario of ['native actions', 'video', 'unhosted still', 'live playback', 'analysis']) {
    test(`supplied GUI supports ${scenario} through its public integration contract`, async ({ page }, info) => {
        const analysis = scenario === 'analysis', live = scenario === 'live playback';
        const media = ['video', 'unhosted still', 'live playback'].includes(scenario);
        const hostEvents = scenario !== 'unhosted still';
        const directory = info.outputPath('source');
        await fs.mkdir(directory, { recursive: true });
        const recording = path.join(directory, 'fixture.sds'), metadataPath = path.join(directory, 'fixture.sds.yml');
        const metadata = analysis ? 'sds:\n  name: Gyroscope\n  sample-frequency: 256\n  content:\n' +
            ['x', 'y', 'z'].map(name => `    - {value: ${name}, type: float, unit: rad/s}\n`).join('') : media ?
            'sds:\n  name: Camera\n  tick-frequency: 8\n  content:\n    - video: {pixel_format: RGB888, width: 2, height: 1, fps: 2, codec: raw}\n' :
            'sds:\n  name: Measurements\n  tick-frequency: 8\n  sample-frequency: 2\n  content:\n    - {value: reading, type: uint16_t}\n';
        const bytes = Buffer.alloc(8 + (analysis ? 256 * 12 : media ? 24 : 8));
        bytes.writeUInt32LE(bytes.length - 8, 4);
        if (analysis) for (let i = 0; i < 256; i++) for (let channel = 0; channel < 3; channel++) {
            bytes.writeFloatLE(Math.sin(2 * Math.PI * 8 * i / 256) + channel, 8 + i * 12 + channel * 4);
        }
        if (media) bytes.fill(Buffer.from([250, 10, 20]), 8);
        await fs.writeFile(recording, bytes); await fs.writeFile(metadataPath, metadata);
        let expectedBytes = bytes;
        const backend = createFileSdsBackend(root, recording, { metadataPath, ...(live && { live: true as const }) });
        const binding = await backend.openView();
        const events: unknown[] = [], methods: string[] = [], bounds: number[] = [], extents: number[] = [], graphs: number[] = [];
        backend.onViewEvent(binding.token, name => { events.push(name); });
        page.on('websocket', socket => {
            socket.on('framereceived', ({ payload }) => {
                if (typeof payload === 'string') {
                    const message = JSON.parse(payload);
                    if (message.type === 'catalogue') extents.push(message.catalogue.streams[0]?.end);
                } else if (payload.length >= 32 && payload.readUInt8(10) === 1) graphs.push(payload.readUInt16LE(8));
            });
            socket.on('framesent', ({ payload }) => {
                if (typeof payload !== 'string') return;
                const message = JSON.parse(payload);
                if (message.type === 'call') methods.push(message.method);
                if (message.method === 'play') bounds.push(message.params.end);
            });
        });
        const assets = path.join(root, 'out/system-analyzer/assets');
        const server = createServer((_request, response) => {
            response.setHeader('Content-Type', 'text/html; charset=utf-8');
            response.end(`<!doctype html><link rel="stylesheet" href="/viewer.css"><link rel="stylesheet" href="/codicons/codicon.css">
                <div id="viewer" style="height:95vh"></div><script src="/viewer.js"></script><script>
                ${analysis ? 'ViewerUI.registerView({version:1,id:"sample-probe",label:"Sample vectors",placement:"group",match:({signals})=>signals.map(signal=>signal.id),draw:({ctx})=>ctx.fillRect(0,0,1,1)});' : ''}
                const viewer=ViewerUI.mount(document.getElementById('viewer'),${JSON.stringify({
        endpoint: binding.url, sourceId: binding.sourceId, token: binding.token, profile: 'sds', hostEvents, readOnly: true,
    })});addEventListener('pagehide',()=>viewer.dispose());</script>`);
        });
        server.listen(0, '127.0.0.1'); await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Missing server address');
        const url = `http://127.0.0.1:${address.port}`;
        try {
            const files = new Set(['/viewer.js', '/viewer.css', '/codicons/codicon.css', '/codicons/codicon.ttf']);
            await page.route(`${url}/**`, async route => {
                const name = new URL(route.request().url()).pathname;
                if (name === '/') await route.continue();
                else if (files.has(name)) await route.fulfill({ path: path.join(assets, name.slice(1)) });
                else await route.fulfill({ status: 404 });
            });
            if (scenario === 'video') {
                // D4 / A5. Identical pixels make the frame start time essential to identify frame two.
                const frame = (time: number) => backend.call('media', { streamId: 'sds', action: 'image', time }, binding.token);
                const second = await frame(0.75);
                expect(second).toMatchObject({ time: 0.5, width: 2, height: 1 });
                expect(await imagePixels(page, second)).toEqual([250, 10, 20, 255, 250, 10, 20, 255]);
                await expect(frame(2)).resolves.toBeNull();
            }
            await page.goto(url);
            await expect.poll(() => methods).toContain('inspect');
            if (analysis) {
                await page.getByText('x', { exact: true }).first().click({ button: 'right' });
                await page.getByRole('menuitemcheckbox', { name: 'Show Spectrogram', exact: true }).click();
                await page.getByText('Spectrogram', { exact: true }).last().scrollIntoViewIfNeeded();
                await expect.poll(() => graphs).toContain(5);
                await page.getByText('Gyroscope', { exact: true }).first().click({ button: 'right' });
                await page.getByRole('menuitemcheckbox', { name: 'Show 3D angular velocity', exact: true }).click();
                await page.getByText('3D angular velocity', { exact: true }).last().scrollIntoViewIfNeeded();
                await expect.poll(() => graphs).toContain(6);
                await page.getByText('Gyroscope', { exact: true }).first().click({ button: 'right' });
                await page.getByRole('menuitemcheckbox', { name: 'Show Sample vectors', exact: true }).click();
                await page.getByText('Sample vectors', { exact: true }).last().scrollIntoViewIfNeeded();
                await expect.poll(() => graphs).toContain(7);
            } else if (media) {
                await expect(page.locator('.sv-thumb img')).toBeVisible();
                if (!live) {
                    await page.getByRole('button', { name: 'Open video window for Camera' }).click();
                    if (hostEvents) {
                        await expect.poll(() => events).toContain('openMedia');
                        await expect(page.locator('#viewer dialog')).toHaveCount(0);
                    } else {
                        const dialog = page.locator('#viewer dialog');
                        await expect(dialog.locator('img')).toBeVisible();
                        await dialog.getByRole('button', { name: 'Close preview' }).click();
                        await expect(dialog).toHaveCount(0);
                    }
                }
                await page.getByRole('button', { name: 'Play / Pause Camera' }).click();
                await expect.poll(() => bounds).toEqual([2]);
                if (live) {
                    const appended = Buffer.from(bytes); appended.writeUInt32LE(16);
                    await fs.appendFile(recording, appended); expectedBytes = Buffer.concat([bytes, appended]);
                    await expect.poll(() => extents).toContain(4);
                    expect(bounds).toEqual([2]);
                }
                await page.getByRole('button', { name: 'Play / Pause Camera' }).click();
                await expect.poll(() => methods).toContain('pause');
                if (live) {
                    const appended = Buffer.from(bytes); appended.writeUInt32LE(32);
                    await fs.appendFile(recording, appended); expectedBytes = Buffer.concat([expectedBytes, appended]);
                    await expect.poll(() => extents).toContain(6);
                    expect(bounds).toEqual([2]);
                    await page.getByRole('button', { name: 'Play / Pause Camera' }).click();
                    await expect.poll(() => bounds).toEqual([2, 6]);
                }
            } else {
                await page.getByText('reading', { exact: true }).first().click({ button: 'right' });
                await page.getByRole('menuitem', { name: 'Open in Separate Window', exact: true }).click();
                await expect.poll(() => events).toContain('openSignal');
                await expect(page.locator('.sv-focused')).toHaveCount(0);
                await page.getByText('reading', { exact: true }).first().click({ button: 'right' });
                await page.getByRole('menuitem', { name: 'Export signal…', exact: true }).click();
                await expect.poll(() => events).toContain('export');
            }
            expect(events).not.toContain('addTagFile');
            await page.goto('about:blank');
            expect(await fs.readFile(recording)).toEqual(expectedBytes);
            expect(await fs.readFile(metadataPath, 'utf8')).toBe(metadata);
            expect((await fs.readdir(directory)).sort()).toEqual(['fixture.sds', 'fixture.sds.yml']);
        } finally {
            await page.goto('about:blank').catch(() => {}); await backend.dispose();
            await new Promise<void>(resolve => server.close(() => resolve()));
        }
    });
}
