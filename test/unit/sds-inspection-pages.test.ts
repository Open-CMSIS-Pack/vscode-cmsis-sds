// generated with AI
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openSource } from '../../src/backend/sdsSource';

const require = createRequire(import.meta.url);
const { RecordingSnapshot } = require('../../src/backend/report-runtime/examples/backends/viewer-backend/recording.js');
const cleanup: Array<() => Promise<void>> = [];
const context = () => ({ signal: new AbortController().signal, notify: async () => {} });
const metadata = 'sds:\n  sample-frequency: 1000000\n  header:\n    - {value: sequence, type: uint16_t}\n  content:\n    - {value: value, type: uint16_t}\n';
function bytes(count: number) {
    const data = Buffer.alloc(10 + 2 * count);
    data.writeUInt32LE(1000);
    data.writeUInt32LE(2 + count * 2, 4);
    data.writeUInt16LE(37, 8);
    for (let i = 0; i < count; i++) { data.writeUInt16LE(i, 10 + 2 * i); }
    return data;
}
async function fixture(count = 17000, live = false, notify: () => void = () => {}) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-pages-'));
    const filePath = path.join(directory, 'recording.sds');
    const metadataPath = path.join(directory, 'recording.sds.yml');
    fs.writeFileSync(filePath, bytes(count));
    fs.writeFileSync(metadataPath, metadata);
    const source = await openSource({ filePath, metadataPath, format: live ? 'live-numeric' : 'static-numeric' },
        { ...context(), notify: async event => { if (event === 'catalogue') { notify(); } } });
    cleanup.push(async () => { await source.dispose(); fs.rmSync(directory, { recursive: true, force: true }); });
    return { source, filePath, metadataPath };
}
afterEach(async () => { vi.useRealTimers(); await Promise.all(cleanup.splice(0).map(dispose => dispose())); });

describe('SDS inspection paging', () => {
    it('retrieves every record beyond the legacy inspection limit in exact bounded pages, online and offline', async () => {
        const { source } = await fixture();
        expect(source.catalogue().capabilities).toContain('inspectPaging');
        expect(() => source.inspect({ streamId: 'sds', time: 1 })).toThrow(/16384 values/);
        const offline = new RecordingSnapshot(JSON.parse(JSON.stringify(await source.exportCapture({}, context()))));
        expect(offline.catalogue.capabilities).toContain('inspectPaging');
        const records: unknown[] = [];
        for (let recordOffset = 0; recordOffset < 17000; recordOffset += 64) {
            const params = { streamId: 'sds', time: 1, recordOffset, recordLimit: 64 };
            const page = source.inspect(params)!;
            expect(page).toMatchObject({ recordOffset, recordCount: 17000, byteOffset: 0, header: { sequence: 37 } });
            expect(page.records.length).toBe(Math.min(64, 17000 - recordOffset));
            expect(offline.inspect(params)).toMatchObject(page);
            records.push(...page.records);
        }
        expect(records).toEqual(Array.from({ length: 17000 }, (_, value) => ({ value })));
        expect(source.inspect({ streamId: 'sds', time: 1, recordOffset: 17000, recordLimit: 128 })).toMatchObject({ records: [], recordCount: 17000 });
    });

    it.each([
        { recordOffset: 0 }, { recordLimit: 64 }, { recordOffset: -1, recordLimit: 64 },
        { recordOffset: 0.5, recordLimit: 64 }, { recordOffset: Infinity, recordLimit: 64 },
        { recordOffset: 0, recordLimit: 0 }, { recordOffset: 0, recordLimit: 129 },
        { recordOffset: 0, recordLimit: 1.5 }, { recordOffset: 4, recordLimit: 64 },
    ])('rejects malformed or out-of-range paging: %j', async page => {
        const { source } = await fixture(3);
        const offline = new RecordingSnapshot(await source.exportCapture({}, context()));
        const params = { streamId: 'sds', time: 1, ...page };
        expect(() => source.inspect(params)).toThrow();
        expect(() => offline.inspect(params)).toThrow();
        try { source.inspect(params); } catch (error) { expect(error).toMatchObject({ code: 'invalidRequest' }); }
    });

    it('does not return stale pages while live metadata is invalid and resumes with the new capture after recovery', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        let changed = () => {};
        const { source, filePath, metadataPath } = await fixture(3, true, () => changed());
        const page = { streamId: 'sds', time: 1, recordOffset: 0, recordLimit: 64 };
        expect(source.inspect(page)).toMatchObject({ recordCount: 3 });
        const refresh = async (mutate: () => void) => {
            const notified = new Promise<void>(resolve => { changed = resolve; });
            mutate();
            await vi.advanceTimersByTimeAsync(250);
            await notified;
        };
        await refresh(() => fs.writeFileSync(metadataPath, 'invalid metadata'));
        expect(() => source.inspect(page)).toThrow(/Cannot load SDS metadata/);
        await refresh(() => { fs.writeFileSync(filePath, bytes(5)); fs.writeFileSync(metadataPath, metadata); });
        expect(source.inspect(page)).toMatchObject({ recordCount: 5, records: [{ value: 0 }, { value: 1 }, { value: 2 }, { value: 3 }, { value: 4 }] });
    });
});
