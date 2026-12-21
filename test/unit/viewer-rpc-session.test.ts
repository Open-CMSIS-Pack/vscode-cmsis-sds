import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { ViewerSession } = require('../../src/backend/viewer-rpc/session.js');
const { WebSocket } = require('ws');

const MiB = 1024 * 1024;

function session(bufferedAmount = 0) {
    const socket = { readyState: WebSocket.OPEN, bufferedAmount, send: vi.fn(), close: vi.fn() };
    return { socket, viewer: new ViewerSession({}, {}, socket, 1) };
}

describe('viewer RPC outbound limits', () => {
    it('admits binary frames at 16 MiB and rejects the next byte', () => {
        const { socket, viewer } = session();
        const block = new Uint8Array(16 * MiB + 1);

        expect(viewer.send(block.subarray(0, 16 * MiB))).toBe(true);
        expect(viewer.send(block)).toBe(false);
        expect(socket.send).toHaveBeenCalledTimes(1);
        expect(socket.close).toHaveBeenCalledWith(1009, expect.stringContaining('response size limit'));
    });

    it('measures JSON in UTF-8 bytes rather than UTF-16 code units', () => {
        const { socket, viewer } = session();
        const text = '\u00e9'.repeat(8 * MiB - 1);

        expect(viewer.send(text)).toBe(true);
        expect(viewer.send(text + 'a')).toBe(false);
        expect(socket.send).toHaveBeenCalledTimes(1);
        expect(socket.close).toHaveBeenCalledWith(1009, expect.any(String));
    });

    it('accounts for the existing send backlog and the next frame header', () => {
        const { socket, viewer } = session(32 * MiB - 14);

        expect(viewer.send(null)).toBe(true);
        socket.bufferedAmount++;
        expect(viewer.send(null)).toBe(false);
        expect(socket.send).toHaveBeenCalledTimes(1);
        expect(socket.close).toHaveBeenCalledWith(1013, expect.stringContaining('cannot keep up'));
    });
});
