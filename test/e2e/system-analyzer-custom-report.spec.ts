// generated with AI
import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createReportService } from '../../src/backend/reportService';
import { createViewModuleRegistry } from '../../src/backend/viewModules';

test('portable custom views retain enabled state and hidden definitions without source files or network', async ({ page, context }, info) => {
    const root = path.resolve(__dirname, '../..'), directory = info.outputPath('custom');
    await fs.mkdir(directory, { recursive: true });
    const recording = path.join(directory, 'signal.0.sds'), output = path.join(directory, 'report.html');
    const metadata = path.join(directory, 'signal.sds.yml');
    const bytes = Buffer.alloc(264);
    bytes.writeUInt32LE(256, 4);
    for (let i = 0; i < 256; i++) bytes[8 + i] = i;
    await fs.writeFile(recording, bytes);
    await fs.writeFile(metadata, 'sds:\n  name: Samples\n  sample-frequency: 256\n  content:\n    - {value: reading, type: uint8_t}\n');
    const registry = createViewModuleRegistry();
    for (const id of ['enabled-probe', 'hidden-probe']) {
        registry.registerViewModule(id, `registerView({version:1,id:${JSON.stringify(id)},label:${JSON.stringify(id)},placement:'group',
            match:({signals})=>signals.map(signal=>signal.id),draw:({ctx,block})=>{
                globalThis.customSamples ||= {}; globalThis.customSamples[${JSON.stringify(id)}] = [...block.items.flatMap(item=>item.values),...(block.cursorSample?.values||[])];
                ctx.fillStyle='#f00';ctx.fillRect(0,0,20,20);
            }});`);
    }
    const shown = JSON.stringify(['view', 'enabled-probe', 'sds', 'content:reading']);
    const service = createReportService(root, registry.snapshot);
    await service.createReport({ recording, output, state: {
        streamIds: ['sds'], signalIds: ['content:reading'], shownViews: [shown], timelineLayers: { grid: false }, start: 0, end: 1, cursor: 0.5,
    } });
    await service.dispose();
    registry.dispose();
    await fs.unlink(recording);
    await fs.unlink(metadata);
    const errors: string[] = [], external: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^https?:/.test(request.url())) external.push(request.url()); });
    await context.setOffline(true);
    await page.goto(pathToFileURL(output).href);
    await expect(page.getByText('enabled-probe', { exact: true }).last()).toBeVisible();
    const samples = (id: string) => page.evaluate(id => {
        return (globalThis as unknown as { customSamples?: Record<string, number[]> }).customSamples?.[id] || [];
    }, id);
    await expect.poll(async () => (await samples('enabled-probe')).length).toBeGreaterThan(0);
    expect((await samples('enabled-probe')).every(value => Number.isInteger(value) && value >= 0 && value < 256)).toBe(true);
    expect(await samples('hidden-probe')).toEqual([]);
    const heading = page.locator('.sv-panel-name strong');
    await expect(heading).toHaveText('signal');
    await heading.click({ button: 'right' });
    await expect(page.getByRole('menuitemcheckbox', { name: 'Show enabled-probe', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('menuitemcheckbox', { name: 'Show hidden-probe', exact: true })).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('menuitemcheckbox', { name: 'Show hidden-probe', exact: true }).click();
    await page.getByText('hidden-probe', { exact: true }).last().scrollIntoViewIfNeeded();
    await expect.poll(async () => (await samples('hidden-probe')).length).toBeGreaterThan(0);
    expect((await samples('hidden-probe')).every(value => Number.isInteger(value) && value >= 0 && value < 256)).toBe(true);
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
    expect((await fs.readdir(directory)).sort()).toEqual(['report.html']);
    await page.goto('about:blank');
});
