// generated with AI
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { openSource } from '../../src/backend/sdsSource';

function block(tick: number, value: number) {
    const bytes = Buffer.alloc(9);
    bytes.writeUInt32LE(tick);
    bytes.writeUInt32LE(1, 4);
    bytes[8] = value;
    return bytes;
}

it('marks only verified successful appends for shared UI live following', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-live-events-'));
    const filePath = path.join(directory, 'source.sds');
    const metadataPath = path.join(directory, 'source.sds.yml');
    const metadata = 'sds:\n  name: Original\n  sample-frequency: 1000\n  content:\n    - {value: reading, type: uint8_t}\n';
    fs.writeFileSync(filePath, block(0, 1));
    fs.writeFileSync(metadataPath, metadata);
    const events: unknown[] = [];
    let changed = () => {};
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const source = await openSource({ filePath, metadataPath, format: 'live-numeric' }, {
        signal: new AbortController().signal,
        notify: async (event, payload) => {
            if (event === 'data') { events.push(payload); }
            if (event === 'catalogue') { changed(); }
        },
    });
    try {
        const refresh = async (mutate: () => void) => {
            const notified = new Promise<void>(resolve => { changed = resolve; });
            mutate();
            await vi.advanceTimersByTimeAsync(250);
            await notified;
        };
        await refresh(() => fs.appendFileSync(filePath, block(1000, 2)));
        expect(events.at(-1)).toMatchObject({ appendOnly: true, streamId: 'sds', resetPlayback: false, range: { start: 0, end: 1 } });
        await refresh(() => fs.writeFileSync(metadataPath, metadata.replace('Original', 'Renamed')));
        expect(events.at(-1)).toMatchObject({ resetPlayback: true });
        expect(events.at(-1)).not.toHaveProperty('appendOnly');
        await refresh(() => fs.writeFileSync(filePath, Buffer.concat([block(0, 3), block(1000, 4)])));
        expect(events.at(-1)).toMatchObject({ resetPlayback: true });
        expect(events.at(-1)).not.toHaveProperty('appendOnly');
        await refresh(() => fs.unlinkSync(filePath));
        expect(events.at(-1)).toMatchObject({ resetPlayback: true });
        expect(events.at(-1)).not.toHaveProperty('appendOnly');
        await refresh(() => fs.writeFileSync(filePath, block(0, 1)));
        expect(events.at(-1)).toMatchObject({ resetPlayback: true });
        expect(events.at(-1)).not.toHaveProperty('appendOnly');
        await refresh(() => fs.appendFileSync(filePath, Buffer.from([1])));
        const count = events.length;
        if (!('finalize' in source)) { throw new Error('Expected live source'); }
        await expect(source.finalize()).rejects.toMatchObject({ code: 'readFailed' });
        expect(events).toHaveLength(count + 1);
        expect(events.at(-1)).toEqual({ resetPlayback: true });
    } finally {
        await source.dispose();
        vi.useRealTimers();
        fs.rmSync(directory, { recursive: true, force: true });
    }
});
