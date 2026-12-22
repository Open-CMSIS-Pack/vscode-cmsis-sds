// generated with AI
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openSource } from '../../src/backend/sdsSource';

const require = createRequire(import.meta.url);
const { BackendController } = require('../../src/backend/viewer-rpc/index.js');
const cleanup: Array<() => Promise<void>> = [];
function block(tick: number) {
    const bytes = Buffer.alloc(9);
    bytes.writeUInt32LE(tick);
    bytes.writeUInt32LE(1, 4);
    bytes[8] = 42;
    return bytes;
}
async function fixture(bytes: Buffer, preview = false) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-finalize-'));
    const filePath = path.join(directory, 'recording.sds');
    fs.writeFileSync(filePath, bytes);
    const notify = vi.fn(async () => {});
    const source = await openSource({ filePath, format: 'live-data-size', ...(preview && { preview: true }) }, { signal: new AbortController().signal, notify });
    cleanup.push(async () => { await source.dispose(); fs.rmSync(directory, { recursive: true, force: true }); });
    if (!('finalize' in source)) { throw new Error('Expected live source'); }
    return { source, filePath, notify };
}
afterEach(async () => { vi.useRealTimers(); await Promise.all(cleanup.splice(0).map(dispose => dispose())); });

describe('authoritative live SDS finalization', () => {
    it('makes one last verified capture and stops polling after explicit owner finalization', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const next = block(1000);
        const { source, filePath } = await fixture(Buffer.concat([block(0), next.subarray(0, 4)]));
        fs.appendFileSync(filePath, next.subarray(4));
        const first = source.finalize();
        expect(source.finalize()).toBe(first);
        await first;
        expect(source.catalogue().streams[0]).toMatchObject({ blockCount: 2 });
        expect(vi.getTimerCount()).toBe(0);
        fs.writeFileSync(filePath, block(2000));
        await vi.advanceTimersByTimeAsync(1000);
        expect(source.catalogue().streams[0]).toMatchObject({ blockCount: 2 });
        const capture = await source.exportCapture({}, { signal: new AbortController().signal });
        expect(capture).toMatchObject({ streams: [{ blocks: [{ time: 0 }, { time: 1 }] }] });
    });

    it('distinguishes a growing partial tail from a confirmed finalized truncation and invalidates reads', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { source, notify } = await fixture(Buffer.concat([block(0), Buffer.from([1, 2])]));
        expect(source.inspect({ streamId: 'sds', time: 0 })).toMatchObject({ size: 1 });
        expect(source.catalogue().streams[0].status).toBeUndefined();
        await expect(source.finalize()).rejects.toMatchObject({ code: 'readFailed' });
        expect(source.catalogue().streams[0]).toMatchObject({ status: 'error', diagnostics: [{ message: expect.stringContaining('finalized SDS recording has an incomplete trailing block') }] });
        expect(() => source.inspect({ streamId: 'sds', time: 0 })).toThrow(/finalized/);
        expect(notify).toHaveBeenCalledWith('data', { resetPlayback: true });
        expect(vi.getTimerCount()).toBe(0);
    });

    it('keeps the verified prefix readable in a preview after finalization but rejects partial exports', async () => {
        const { source } = await fixture(Buffer.concat([block(0), block(1000).subarray(0, 8)]), true);
        await expect(source.finalize()).rejects.toMatchObject({ code: 'readFailed' });
        expect(source.catalogue().streams[0].diagnostics).toMatchObject([
            { severity: 'error', timeslot: 1000, byteOffset: 9, guidance: expect.stringMatching(/recapture/) },
        ]);
        expect(source.inspect({ streamId: 'sds', time: 0 })).toMatchObject({ size: 1 });
        await expect(source.exportCapture({}, { signal: new AbortController().signal })).rejects.toThrow(/incomplete/);
    });

    it('allows only the trusted controller IPC command to finalize a source', async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-finalize-owner-'));
        const adapterPath = path.join(directory, 'adapter.cjs');
        fs.writeFileSync(adapterPath, 'exports.openSource = () => { let finalized = false; return { catalogue: () => ({ sourceId: "owner-test", signals: [], streams: [], tree: [] }), finalize: () => { finalized = true; }, fit: () => ({ start: finalized ? 1 : 0, end: 1 }), dispose() {} }; };');
        const controller = new BackendController({ adapterPath });
        try {
            await controller.openView();
            await expect(controller.call('finalize')).rejects.toMatchObject({ code: 'unsupportedFormat' });
            expect(await controller.call('fit')).toEqual({ start: 0, end: 1 });
            await controller.finalizeSource();
            expect(await controller.call('fit')).toEqual({ start: 1, end: 1 });
        } finally {
            await controller.dispose();
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });
});
