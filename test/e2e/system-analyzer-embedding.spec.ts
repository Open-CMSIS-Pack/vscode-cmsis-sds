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
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(__filename);
const root = path.resolve(__dirname, '../..');

test('a standalone application mounts, resizes, interacts with and disposes two independent package instances', async ({ page }) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'analyzer-embedding-'));
    const errors: string[] = [];
    const traffic: { token?: string; signals: string[]; viewports: number; graphs: number; closed: boolean }[] = [];
    let example: { url: string; bindings: { url: string; token: string; sourceId: string }[]; close(): Promise<void> } | undefined;
    try {
        // Run from a separate application tree containing only the generic runtime,
        // the installed UI package and the example. No extension or SDS adapter exists here.
        await fs.cp(path.join(root, 'examples/system-analyzer'), directory, { recursive: true });
        await fs.mkdir(path.join(directory, 'runtime'));
        for (const name of ['controller.js', 'worker.js']) {
            await fs.copyFile(path.join(root, 'out/system-analyzer/backend', name), path.join(directory, 'runtime', name));
        }
        for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.txt', 'WS-LICENSE']) {
            await fs.copyFile(path.join(root, 'out/system-analyzer', name), path.join(directory, name));
        }
        await fs.cp(path.dirname(require.resolve('cmsis-timeline-ui')), path.join(directory, 'node_modules/cmsis-timeline-ui'), { recursive: true });
        const { startExample } = require(path.join(directory, 'server.cjs'));
        example = await startExample(path.join(directory, 'runtime'));
        if (!example) { throw new Error('Example did not start'); }
        await page.addInitScript(() => {
            for (const name of ['acquireVsCodeApi', 'require', 'process']) {
                Object.defineProperty(window, name, { get() { throw new Error('Forbidden host API accessed: ' + name); } });
            }
        });
        page.on('pageerror', error => errors.push(error.message));
        page.on('websocket', socket => {
            const connection: (typeof traffic)[number] = { signals: [], viewports: 0, graphs: 0, closed: false };
            traffic.push(connection);
            socket.on('close', () => { connection.closed = true; });
            socket.on('framesent', ({ payload }) => {
                if (typeof payload !== 'string') { return; }
                const frame = JSON.parse(payload);
                if (frame.type === 'register') { connection.token = frame.token; }
                if (frame.type === 'viewport') { connection.viewports++; }
            });
            socket.on('framereceived', ({ payload }) => {
                if (typeof payload === 'string') {
                    const frame = JSON.parse(payload);
                    if (frame.type === 'registered') { connection.signals = frame.catalogue.signals.map((signal: { id: string }) => signal.id); }
                } else if (payload.length >= 48 && payload.readUInt8(10) === 1) { connection.graphs++; }
            });
        });
        await page.goto(example.url);
        await expect.poll(() => traffic.length).toBe(2);
        await expect.poll(() => traffic.map(connection => connection.signals)).toEqual([['temperature'], ['pressure']]);
        expect(traffic[0].token).not.toBe(traffic[1].token);
        await expect.poll(() => traffic.every(connection => connection.graphs > 0)).toBe(true);
        const counts = traffic.map(connection => connection.viewports);
        await page.setViewportSize({ width: 1320, height: 950 });
        await expect.poll(() => traffic.every((connection, i) => connection.viewports > counts[i])).toBe(true);
        const first = page.locator('#first .viewer');
        const second = page.locator('#second .viewer');
        await expect(first.getByText('Temperature', { exact: true }).first()).toBeVisible();
        await expect(first.getByText('Pressure', { exact: true })).toHaveCount(0);
        await expect(second.getByText('Pressure', { exact: true }).first()).toBeVisible();
        const beforeInteraction = traffic[0].viewports;
        await first.hover({ position: { x: 500, y: 140 } });
        await page.mouse.wheel(0, -400);
        await expect.poll(() => traffic[0].viewports).toBeGreaterThan(beforeInteraction);
        await page.getByRole('button', { name: 'Close temperature view', exact: true }).click();
        await expect(page.locator('#first')).toHaveAttribute('data-closed', 'true');
        await expect.poll(() => traffic[0].closed).toBe(true);
        expect(traffic[1].closed).toBe(false);
        const replay = new WebSocket(example.bindings[0].url);
        try {
            await once(replay, 'open');
            const closed = once(replay, 'close');
            replay.send(JSON.stringify({ type: 'register', version: '1.0', token: example.bindings[0].token }));
            expect((await closed)[0]).toMatchObject({ code: 1008 });
        } finally { replay.close(); }
        const beforeSecond = traffic[1].viewports;
        await second.hover({ position: { x: 500, y: 140 } });
        await page.mouse.wheel(0, -400);
        await expect.poll(() => traffic[1].viewports).toBeGreaterThan(beforeSecond);
        await page.getByRole('button', { name: 'Close pressure view', exact: true }).click();
        await expect(page.locator('#second')).toHaveAttribute('data-closed', 'true');
        await expect.poll(() => traffic.every(connection => connection.closed)).toBe(true);
        expect(errors).toEqual([]);
        await page.goto('about:blank');
        await example.close();
        await expect(fetch(example.url)).rejects.toThrow();
    } finally {
        await page.goto('about:blank').catch(() => {});
        await example?.close();
        // This path comes exclusively from the temporary application mkdtemp above.
        await fs.rm(directory, { recursive: true, force: true });
    }
});
