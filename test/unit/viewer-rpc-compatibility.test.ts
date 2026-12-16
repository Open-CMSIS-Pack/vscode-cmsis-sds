// generated with AI
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { ViewerSession } = require('../../src/backend/viewer-rpc/session.js');
const { BackendWorker } = require('../../src/backend/viewer-rpc/worker.js');
const { WebSocket } = require('ws');

function socket() {
    return { readyState: WebSocket.OPEN, bufferedAmount: 0, send: vi.fn(), close: vi.fn() };
}
function session(runtime: ReturnType<typeof worker>, id = 1) {
    const ws = socket();
    const view = new ViewerSession(runtime, {}, ws, id, 1, 1);
    view.registered = true;
    view.catalogue = { streams: [{ id: 'stream' }], signals: [] };
    return { view, ws, request: (requestId: number, params = {}) => view.receive({ type: 'call', sessionId: id,
        requestId, method: 'inspect', params }) };
}
function worker(inspect: (params: Record<string, unknown>) => unknown) {
    return { source: { inspect }, activeCalls: 0, calls: undefined as unknown as { pending: unknown[]; bytes: number } };
}

it('serves original-viewer inspection bursts without dropping lanes and retains execution limits', async () => {
    let active = 0, maximum = 0;
    const runtime = worker(async params => {
        maximum = Math.max(maximum, ++active);
        await setImmediate();
        active--;
        return params;
    });
    const sessions = Array.from({ length: 5 }, (_, index) => session(runtime, index + 1));
    await Promise.all(sessions.flatMap(client => Array.from({ length: 65 }, (_, index) => client.request(index + 1, { time: index }))));
    expect(maximum).toBe(32);
    expect(runtime.activeCalls).toBe(0);
    for (const client of sessions) {
        const messages: Array<{ type: string; result: { time: number } }> = client.ws.send.mock.calls.map(([data]: [string]) => JSON.parse(data));
        expect(messages).toHaveLength(65);
        expect(messages.every(message => message.type === 'result')).toBe(true);
        expect(messages.map(message => message.result.time).sort((a: number, b: number) => a - b)).toEqual(Array.from({ length: 65 }, (_, i) => i));
        expect(client.view.activeCalls).toBe(0);
        expect(client.view.pendingCalls).toBe(0);
    }
    expect(runtime.calls.bytes).toBe(0);
});

it('cancels queued calls on disposal and does not release active slots before source work settles', async () => {
    let complete!: () => void;
    const blocked = new Promise<void>(resolve => { complete = resolve; });
    const inspect = vi.fn(() => blocked);
    const runtime = worker(inspect), client = session(runtime);
    const requests = Array.from({ length: 65 }, (_, index) => client.request(index + 1));
    await setImmediate();
    expect(inspect).toHaveBeenCalledTimes(8);
    expect(client.view.pendingCalls).toBe(57);
    await client.view.dispose();
    expect(client.view.pendingCalls).toBe(0);
    expect(runtime.calls.pending).toHaveLength(0);
    expect(runtime.calls.bytes).toBe(0);
    expect(runtime.activeCalls).toBe(8);
    complete();
    await Promise.all(requests);
    expect(runtime.activeCalls).toBe(0);
    expect(inspect).toHaveBeenCalledTimes(8);
    expect(client.ws.send).not.toHaveBeenCalled();
});

it('rejects excess queued requests explicitly and frees queue accounting after reassignment', async () => {
    let complete!: () => void;
    const blocked = new Promise<void>(resolve => { complete = resolve; });
    const runtime = worker(() => blocked), client = session(runtime);
    const requests = Array.from({ length: 264 }, (_, index) => client.request(index + 1));
    await client.request(265);
    expect(client.view.pendingCalls).toBe(256);
    expect(JSON.parse(client.ws.send.mock.calls.at(-1)![0])).toMatchObject({ type: 'error', requestId: 265,
        code: 'readFailed', message: expect.stringContaining('queue limit') });
    client.view.assignment.abort();
    complete();
    await Promise.all(requests);
    expect(runtime.calls.pending).toHaveLength(0);
    expect(runtime.calls.bytes).toBe(0);
    expect(runtime.activeCalls).toBe(0);
});

it('bounds queued call bytes independently from count', async () => {
    let complete!: () => void;
    const blocked = new Promise<void>(resolve => { complete = resolve; });
    const runtime = worker(() => blocked), client = session(runtime);
    const requests = Array.from({ length: 8 }, (_, index) => client.request(index + 1));
    requests.push(client.request(9, { padding: 'x'.repeat(1024 * 1024) }));
    await client.request(10, { padding: 'x'.repeat(1024 * 1024) });
    expect(client.view.pendingCalls).toBe(1);
    expect(JSON.parse(client.ws.send.mock.calls.at(-1)![0])).toMatchObject({ type: 'error', requestId: 10,
        code: 'readFailed', message: expect.stringContaining('queue limit') });
    client.view.assignment.abort();
    complete(); await Promise.all(requests);
    expect(runtime.calls.bytes).toBe(0);
});

it('preserves immediate overload errors for other RPCs and drains inspection after they settle', async () => {
    let complete!: () => void;
    const blocked = new Promise<void>(resolve => { complete = resolve; });
    const runtime = { ...worker(() => null), source: { inspect: vi.fn(() => 42), fit: () => blocked } };
    const client = session(runtime);
    const fit = (requestId: number) => client.view.receive({ type: 'call', sessionId: 1, requestId, method: 'fit' });
    const active = Array.from({ length: 8 }, (_, index) => fit(index + 1));
    await fit(9);
    expect(JSON.parse(client.ws.send.mock.calls.at(-1)![0])).toMatchObject({ type: 'error', requestId: 9,
        code: 'readFailed', message: expect.stringContaining('Too many active viewer calls') });
    const queued = client.request(10);
    expect(client.view.pendingCalls).toBe(1);
    expect(runtime.source.inspect).not.toHaveBeenCalled();
    complete(); await Promise.all([...active, queued]);
    expect(runtime.source.inspect).toHaveBeenCalledOnce();
    expect(JSON.parse(client.ws.send.mock.calls.at(-1)![0])).toMatchObject({ type: 'result', requestId: 10, result: 42 });
    expect(runtime.activeCalls).toBe(0);
});

it('keeps per-stream ranges for host notifications without replacing the original GUI recording extent', async () => {
    const port = { postMessage: vi.fn() }, runtime = new BackendWorker(port);
    const events = { send: vi.fn() };
    runtime.views.set(1, { session: { id: 1, registered: true, events, catalogueChanged: vi.fn() } });
    await runtime.notify('data', { scope: 'stream', streamId: 'short', range: { start: 2, end: 3 }, appendOnly: true });
    expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ range: { start: 2, end: 3 } }) }));
    expect(events.send).toHaveBeenCalledWith(expect.objectContaining({ type: 'data', streamId: 'short', dataRevision: 2 }));
    expect(events.send.mock.calls[0][0]).not.toHaveProperty('range');
    await runtime.notify('data', { range: { start: 0, end: 10 } });
    expect(events.send.mock.calls[1][0]).toMatchObject({ range: { start: 0, end: 10 } });
});
