// generated with AI
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { BackendController } = require('../../src/backend/viewer-rpc/index.js');

describe('viewer controller startup', () => {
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
