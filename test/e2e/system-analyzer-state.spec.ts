// generated with AI
import { test, expect } from '@playwright/test';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createFileSdsBackend } from '../../src/backend/systemAnalyzer';
import { writeSystemAnalyzerReport } from '../../src/backend/reportService';

test('export restores the selected signals, time interval and marker provided by the UI', async ({ page, context }, info) => {
    const root = path.resolve(__dirname, '../..'), directory = info.outputPath('state');
    await fs.mkdir(directory, { recursive: true });
    const recording = path.join(directory, 'state.0.sds'), metadata = path.join(directory, 'state.sds.yml'), output = path.join(directory, 'state.html');
    const bytes = Buffer.alloc(8 + 16 * 16, 12);
    bytes.writeUInt32LE(0); bytes.writeUInt32LE(256, 4);
    await fs.writeFile(recording, bytes);
    await fs.writeFile(metadata, 'sds:\n  name: State source\n  sample-frequency: 16\n  content:\n' +
        Array.from({ length: 16 }, (_, i) => `    - {value: c${i}, type: uint8_t}\n`).join(''));
    const backend = createFileSdsBackend(root, recording), binding = await backend.openView();
    let exported: Record<string, unknown> | undefined;
    backend.onViewEvent(binding.token, (name, params) => { if (name === 'export') exported = params as Record<string, unknown>; });
    const assets = path.join(root, 'out/system-analyzer/assets');
    const server = createServer((_req, response) => {
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(`<!doctype html><link rel="stylesheet" href="/viewer.css"><link rel="stylesheet" href="/codicons/codicon.css">
            <div id="viewer" style="height:95vh"></div><script src="/viewer.js"></script><script>
            const viewer=ViewerUI.mount(document.getElementById('viewer'),${JSON.stringify({
        endpoint: binding.url, sourceId: binding.sourceId, token: binding.token, profile: 'sds', hostEvents: true,
    })});addEventListener('pagehide',()=>viewer.dispose());</script>`);
    });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No server address');
    const url = `http://127.0.0.1:${address.port}`;
    try {
        const files = new Set(['/viewer.js', '/viewer.css', '/codicons/codicon.css', '/codicons/codicon.ttf']);
        await page.route(`${url}/**`, async route => {
            const name = new URL(route.request().url()).pathname;
            if (name === '/') await route.continue();
            else if (files.has(name)) await route.fulfill({ path: path.join(assets, name.slice(1)) });
            else await route.fulfill({ status: 404 });
        });
        await page.goto(url);
        await expect(page.getByText('c2', { exact: true }).first()).toBeVisible();
        await page.getByTitle('Plot c2', { exact: true }).uncheck();
        await page.evaluate('viewer.navigate(0, 1); viewer.setMarker(0.5)');
        await backend.sendViewEvent(binding.token, 'exportRequest', { format: 'html' });
        await expect.poll(() => exported).toBeTruthy();
        expect(exported).toMatchObject({ visibleStreams: ['sds'], start: 0, end: 1, cursor: 0.5 });
        expect(exported!.visibleSignals).toContain('content:c1');
        expect(exported!.visibleSignals).not.toContain('content:c2');
        const capture = await backend.call('exportCapture', {}, binding.token);
        await writeSystemAnalyzerReport(root, output, capture, { state: exported });
        await page.goto('about:blank');
        await backend.dispose();
        await fs.unlink(recording); await fs.unlink(metadata);
        await context.setOffline(true);
        await page.goto(pathToFileURL(output).href);
        await expect(page.getByTitle('Plot c1', { exact: true })).toBeChecked();
        await expect(page.getByTitle('Plot c2', { exact: true })).not.toBeChecked();
        await expect(page.locator('.sv-ruler-title')).toContainText('Marker 0:500');
        await expect(page.getByRole('toolbar').getByRole('button')).toHaveCount(7);
        await expect(page.locator('.sv-config, .sv-info-row')).toHaveCount(0);
        await expect(page.locator('.sv-statistics')).toContainText('slot: 0 block: 1 of 1 block-size: 256 bytes');
    } finally {
        await page.goto('about:blank').catch(() => {});
        await backend.dispose();
        await new Promise<void>(resolve => server.close(() => resolve()));
    }
});
