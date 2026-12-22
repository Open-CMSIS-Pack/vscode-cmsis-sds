// generated with AI
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openSource } from '../../src/backend/sdsSource';

const directories: string[] = [];
const readers: Array<{ dispose(): void | Promise<void> }> = [];
const metadata = 'sds:\n  sample-frequency: 1000\n  content:\n    - value: reading\n      type: uint8_t\n';
const context = () => ({ signal: new AbortController().signal, notify: async () => {} });
const raster = { t0: 0, dt: 0.001, width: 10, start: 0, end: 0.01 };

function block(value: number) {
    const bytes = Buffer.alloc(9);
    bytes.writeUInt32LE(1, 4);
    bytes[8] = value;
    return bytes;
}

async function fixture(numeric = true) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-static-'));
    directories.push(directory);
    const filePath = path.join(directory, 'recording.sds');
    const metadataPath = path.join(directory, 'recording.sds.yml');
    fs.writeFileSync(filePath, block(7));
    fs.writeFileSync(metadataPath, metadata);
    const reader = await openSource(numeric ? { filePath, metadataPath, format: 'static-numeric' } :
        { filePath, format: 'standalone-data-size' }, context());
    readers.push(reader);
    return { reader, filePath, metadataPath };
}

afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(readers.splice(0).map(reader => reader.dispose()));
    for (const directory of directories.splice(0)) {
        // Only paths created by mkdtempSync above are removed.
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

describe('immutable static SDS sources', () => {
    it('omits Info lanes and exposes block navigation, exact point slots, original ticks and transition snapping', async () => {
        const { reader } = await fixture();
        expect(reader.catalogue().rangeScopes[0]).not.toHaveProperty('infoLane');
        expect(reader.catalogue().rangeScopes[0].blockTimeSlots).toBe(true);
        expect(reader.timeSlot({ scopeId: 1, time: 0, mode: 'at' })).toEqual({ time: 0, end: 0 });
        expect(reader.timeSlot({ scopeId: 1, time: 0.1, mode: 'at' })).toBeNull();
        expect(reader.timeSlot({ scopeId: 1, time: 0.1, mode: 'at', start: 0, end: 1 })).toEqual({ time: 0, end: 0 });
        expect(reader.timeSlot({ scopeId: 1, time: 0, mode: 'next' })).toBeNull();
        expect(() => reader.timeSlot({ scopeId: 2, time: 0, mode: 'at' })).toThrow(/Unknown/);
        expect(reader.cursor({ signalId: 'content:reading', time: 0 })).toMatchObject({ timeslot: 0 });
        await expect(reader.transition({ signalId: 'content:reading', time: 0.1, mode: 'snap' }, context())).resolves.toEqual({ time: 0 });
        await expect(reader.transition({ signalId: 'content:reading', time: 0, mode: 'next' }, context())).resolves.toBeNull();
    });
    it('rejects a same-size payload rewrite instead of serving new values under the old catalogue', async () => {
        const { reader, filePath } = await fixture();
        expect(reader.cursor({ signalId: 'content:reading', time: 0 })).toMatchObject({ value: 7 });
        fs.writeFileSync(filePath, block(9));
        expect(() => reader.cursor({ signalId: 'content:reading', time: 0 })).toThrow(/static SDS input changed/);
        expect(() => reader.catalogue()).toThrow('Reopen the SDS Data View. Use live mode');
        fs.writeFileSync(filePath, block(7));
        expect(() => reader.inspect({ streamId: 'sds', time: 0 })).toThrow(/static SDS input changed/);
    });

    it('rejects stale block counts and navigation after appending to a standalone source', async () => {
        const { reader, filePath } = await fixture(false);
        expect(reader.catalogue().streams[0].blockCount).toBe(1);
        fs.appendFileSync(filePath, block(8));
        expect(() => reader.catalogue()).toThrow(/static SDS input changed/);
        expect(() => reader.navigate({ time: 0, mode: 'next' })).toThrow(/static SDS input changed/);
        expect(() => reader.fit({})).toThrow(/static SDS input changed/);
        await expect(reader.ranges(1, raster, context())).rejects.toMatchObject({ code: 'readFailed' });
    });

    it('rejects a metadata change instead of applying the retained decoding layout', async () => {
        const { reader, metadataPath } = await fixture();
        fs.writeFileSync(metadataPath, metadata.replace('uint8_t', 'int8_t'));
        expect(() => reader.inspect({ streamId: 'sds', time: 0 })).toThrow(/static SDS input changed/);
    });

    it('rejects replacement even while its original payload descriptor is open', async () => {
        const { reader, filePath } = await fixture();
        fs.renameSync(filePath, filePath + '.old');
        fs.writeFileSync(filePath, block(8));
        expect(() => reader.cursor({ signalId: 'content:reading', time: 0 })).toThrow(/static SDS input changed/);
    });

    it('reports deletion explicitly for index-only reads', async () => {
        const { reader, filePath } = await fixture(false);
        fs.unlinkSync(filePath);
        expect(() => reader.fit({})).toThrow(/static SDS input is unavailable.*ENOENT/);
    });

    it('rejects a viewport changed while work yields', async () => {
        const { reader, filePath } = await fixture();
        const pending = reader.viewport({ signalId: 'content:reading' }, raster, context());
        fs.writeFileSync(filePath, block(9));
        await expect(pending).rejects.toMatchObject({ code: 'readFailed' });
    });

    it('checks identity after a payload read before returning its decoded value', async () => {
        const { reader, filePath } = await fixture();
        const read = fs.readSync.bind(fs);
        vi.spyOn(fs, 'readSync').mockImplementationOnce((...args: Parameters<typeof fs.readSync>) => {
            const count = read(...args);
            fs.writeFileSync(filePath, block(9));
            return count;
        });
        expect(() => reader.cursor({ signalId: 'content:reading', time: 0 })).toThrow(/static SDS input changed/);
    });
});
