// generated with AI
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { BackendController } = require('../../src/backend/viewer-rpc/index.js');

describe('viewer controller startup', () => {
    it('starts under an inspected host without inheriting its debugger flags', async () => {
        const directory = mkdtempSync(path.join(tmpdir(), 'sds-inspected-'));
        const adapter = path.join(directory, 'adapter.cjs');
        const host = path.join(directory, 'host.cjs');
        try {
            writeFileSync(adapter, `
                exports.openSource = () => {
                    if (process.execArgv.some(arg => arg.startsWith('--inspect'))) throw Error('Worker inherited inspector');
                    return { catalogue: () => ({ sourceId: 'inspected', signals: [] }) };
                };
            `);
            writeFileSync(host, `
                const { BackendController } = require(process.argv[2]);
                const controller = new BackendController({ adapterPath: process.argv[3] });
                controller.start().then(binding => console.log(binding.sourceId)).finally(() => controller.dispose());
            `);
            // Use a non-pausing inspector to check inheritance without requiring a debugger client in CI.
            const { stdout } = await promisify(execFile)(process.execPath, [
                '--inspect=127.0.0.1:0', host, require.resolve('../../src/backend/viewer-rpc/index.js'), adapter,
            ], { windowsHide: true, timeout: 8000 });
            expect(stdout.trim()).toBe('inspected');
        } finally {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it('terminates stalled startup, rejects shared callers, and permits a fresh retry', async () => {
        const directory = mkdtempSync(path.join(tmpdir(), 'sds-startup-'));
        const adapterPath = path.join(directory, 'adapter.cjs');
        writeFileSync(adapterPath, 'exports.openSource = () => new Promise(() => { setInterval(() => {}, 1000); });');
        const controller = new BackendController({ adapterPath });
        const stopped = vi.fn();
        controller.onStopped(stopped);
        vi.useFakeTimers();
        try {
            const first = controller.start();
            expect(controller.start()).toBe(first);
            const worker = controller.worker;
            const exited = once(worker, 'exit');
            const rejected = expect(first).rejects.toThrow('startup timed out after 10000 ms');
            await vi.advanceTimersByTimeAsync(10000);
            await rejected;
            await exited;
            expect(controller.worker).toBeNull();
            expect(controller.ready).toBe(false);
            expect(stopped).toHaveBeenCalledTimes(1);
            expect(vi.getTimerCount()).toBe(0);
            writeFileSync(adapterPath, 'exports.openSource = () => ({ catalogue: () => ({ sourceId: "retry", signals: [] }), dispose() {} });');
            await expect(controller.start()).resolves.toMatchObject({ sourceId: 'retry' });
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
            await controller.dispose();
            rmSync(directory, { recursive: true, force: true });
        }
    });
});
