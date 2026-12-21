// generated with AI
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
const require = createRequire(import.meta.url);
const { ReportSource, attach } = require('../../src/backend/report-runtime/examples/integrations/viewer-report/offline-worker');

afterEach(() => vi.restoreAllMocks());

async function fixture() {
    const messages: unknown[] = [];
    const scope: { postMessage: (message: unknown) => void; onmessage?: (event: { data: unknown }) => Promise<void> } = { postMessage: message => { messages.push(message); } };
    attach(scope);
    const signal = { id: 'a', streamId: 's', label: 'A', graphType: 1, rangeScopeIds: [2] };
    const capture = { start: 0, end: 10, unit: 's', catalogue: {
        sourceId: 'capture', unit: 's', signals: [signal], streams: [{ id: 's', kind: 'values' }],
        tree: [], rangeScopes: [{ id: 2, scope: 'stream', streamId: 's' }],
    }, streams: [{ id: 's', kind: 'values', blocks: [{ time: 0, records: [{ value: 1 }] }], signals: [{ ...signal, samples: [{ time: 0, value: 1 }] }] }] };
    const send = (data: unknown) => scope.onmessage!({ data });
    await send({ type: 'init', capture });
    await send({ type: 'register', version: '1.0' });
    return { send, messages };
}
const viewport = (requestId: number, count = 1) => ({ type: 'viewport', version: '1.0', sessionId: 1,
    sourceId: 'capture', requestId, viewportRevision: 1, start: 0, end: 10, t0: 0, dt: 1, width: 10,
    traces: Array.from({ length: count }, (_, index) => ({ traceId: index + 1, signalId: 'a', graphType: 1, height: 30, scale: { mode: 'auto' } })), rangeScopeIds: [],
});

describe('offline report admission', () => {
    it('retains target reservations during cancelled reads and recovers after settlement', async () => {
        const { send, messages } = await fixture();
        const finish: (() => void)[] = [];
        const read = vi.spyOn(ReportSource.prototype, 'viewport').mockImplementation(() => new Promise(resolve => finish.push(() => resolve({ min: 0, max: 1, points: [] }))));
        const first = send(viewport(1, 512));
        const second = send(viewport(2, 512));
        expect(read).toHaveBeenCalledTimes(1024);
        await send(viewport(3));
        expect(messages.at(-1)).toMatchObject({ type: 'viewportError', requestId: 3, kind: 'request', message: 'Report viewport capacity exceeded.' });
        await send({ type: 'viewportCancel', sessionId: 1, requestId: 1, viewportRevision: 1 });
        await send(viewport(4));
        expect(messages.at(-1)).toMatchObject({ requestId: 4, kind: 'request' });
        finish.splice(0).forEach(resolve => resolve());
        await Promise.all([first, second]);
        read.mockRestore();
        await send(viewport(5));
        expect(messages.at(-1)).toBeInstanceOf(ArrayBuffer);
        await send(viewport(6, 513));
        expect(messages.at(-1)).toMatchObject({ requestId: 6, message: 'Report viewport target limit exceeded.' });
    });

    it('bounds unsettled viewport count independently from target count', async () => {
        const { send, messages } = await fixture();
        const finish: (() => void)[] = [];
        vi.spyOn(ReportSource.prototype, 'viewport').mockImplementation(() => new Promise(resolve => finish.push(() => resolve({ min: 0, max: 1, points: [] }))));
        const reads = Array.from({ length: 8 }, (_, i) => send(viewport(i + 1)));
        await send(viewport(9));
        expect(messages.at(-1)).toMatchObject({ requestId: 9, message: 'Report viewport capacity exceeded.' });
        finish.forEach(resolve => resolve());
        await Promise.all(reads);
    });

    it('bounds RPC calls and rejects playback outside the assigned catalogue', async () => {
        const { send, messages } = await fixture();
        const finish: (() => void)[] = [];
        const read = vi.spyOn(ReportSource.prototype, 'inspect').mockImplementation(() => new Promise(resolve => finish.push(() => resolve(null))));
        const reads = Array.from({ length: 8 }, (_, i) => send({ type: 'call', sessionId: 1, requestId: i + 1, method: 'inspect', params: { streamId: 's', time: 0 } }));
        await send({ type: 'call', sessionId: 1, requestId: 9, method: 'inspect', params: { streamId: 's', time: 0 } });
        expect(messages.at(-1)).toMatchObject({ type: 'error', requestId: 9, message: 'Report call capacity exceeded.' });
        finish.forEach(resolve => resolve());
        await Promise.all(reads);
        read.mockRestore();
        await send({ type: 'call', sessionId: 1, requestId: 10, method: 'play', params: { streamId: 'other', start: 0, end: 1 } });
        expect(messages.at(-1)).toMatchObject({ type: 'error', requestId: 10, code: 'unknownTarget' });
        await send({ type: 'call', sessionId: 1, requestId: 11, method: 'inspect', params: { streamId: 's', time: 0 } });
        expect(messages.at(-1)).toMatchObject({ type: 'result', requestId: 11 });
    });
});
