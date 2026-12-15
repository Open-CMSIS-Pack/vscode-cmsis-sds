/**
 * Copyright 2026 Arm Limited
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// generated with AI
import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
const require = createRequire(import.meta.url);
const { ViewerSession } = require('../../src/backend/viewer-rpc/session.js');
const { BackendWorker } = require('../../src/backend/viewer-rpc/worker.js');
const { WebSocket } = require('ws');
const { SessionEvents } = require('cmsis-timeline-ui/ui-events');

it('retires playback only for the affected stream or a clock spanning the whole recording', async () => {
    const worker = new BackendWorker({ postMessage: vi.fn() });
    const clocks = ['accelerometer', 'microphone', undefined].map(streamId => ({ streamId, reset: vi.fn() }));
    clocks.forEach((clock, index) => worker.views.set(index, { session: { clock } }));
    await worker.notify('data', { scope: 'stream', streamId: 'accelerometer', resetPlayback: true });
    expect(clocks.map(clock => clock.reset.mock.calls.length)).toEqual([1, 0, 1]);
    await worker.notify('data', { resetPlayback: true });
    expect(clocks.map(clock => clock.reset.mock.calls.length)).toEqual([2, 1, 2]);
});

it('closes the affected socket when pending event keys exceed the backend event budget', () => {
    const socket = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: vi.fn(), close: vi.fn() };
    const session = new ViewerSession({}, {}, socket, 1, 1, 1);
    const event = (streamId: string) => ({ type: 'uiEvent', version: '1.0', sessionId: 1,
        name: 'mediaControl', params: { streamId, action: 'play', time: 0 } });
    session.events.send(event('first'));
    for (let i = 0; i < 256; i++) { expect(session.events.send(event(String(i)))).toBe(true); }
    expect(socket.close).not.toHaveBeenCalled();
    expect(session.events.send(event('overflow'))).toBe(false);
    expect(socket.close).toHaveBeenCalledWith(1013, 'Session event queue limit exceeded');
    expect(session.events.outgoing.size).toBe(0);
});

it('bounds pending event bytes and clears retained values on failure', () => {
    const socket = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: vi.fn(), close: vi.fn() };
    const session = new ViewerSession({}, {}, socket, 1, 1, 1);
    session.events.send({ type: 'catalogue', sessionId: 1 });
    expect(session.events.send({ type: 'catalogue', sessionId: 1, padding: 'x'.repeat(2 * 1024 * 1024) })).toBe(false);
    expect(socket.close).toHaveBeenCalledWith(1013, 'Session event queue limit exceeded');
    expect(session.events.outgoing.size).toBe(0);
});

it('bounds legacy incoming UI events while the host is awaiting completion', async () => {
    let complete!: () => void;
    const pending = new Promise<void>(resolve => { complete = resolve; });
    const socket = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: vi.fn(), close: vi.fn() };
    const runtime = { receiveViewEvent: vi.fn(() => pending) };
    const session = new ViewerSession(runtime, {}, socket, 1, 1, undefined);
    const event = (streamId: string) => ({ type: 'uiEvent', version: '1.0', sessionId: 1,
        name: 'mediaControl', params: { streamId, action: 'play', time: 0 } });
    session.events.receive(event('first'));
    for (let i = 0; i < 257; i++) { session.events.receive(event(String(i))); }
    expect(socket.close).toHaveBeenCalledWith(1013, 'Session event queue limit exceeded');
    expect(session.events.incoming.size).toBe(0);
    complete(); await pending;
    expect(runtime.receiveViewEvent).toHaveBeenCalledOnce();
});

it('interoperates with the immutable package endpoint and coalesces acknowledgable updates', async () => {
    let complete!: () => void;
    const pending = new Promise<void>(resolve => { complete = resolve; });
    const delivered: unknown[] = [];
    const socket = { readyState: WebSocket.OPEN, bufferedAmount: 0,
        send: vi.fn((data: string) => client.receive(JSON.parse(data))), close: vi.fn() };
    const session = new ViewerSession({}, {}, socket, 1, 1, 1);
    const client = new SessionEvents({ sessionId: 1, direction: 'toGui', flow: 1,
        write: (message: unknown) => session.events.receive(message),
        handle: (message: unknown) => { delivered.push(message); if (delivered.length === 1) { return pending; } },
        onError: (error: Error) => { throw error; } });
    session.events.send({ type: 'catalogue', sessionId: 1, catalogueRevision: 1 });
    session.events.send({ type: 'catalogue', sessionId: 1, catalogueRevision: 2 });
    session.events.send({ type: 'catalogue', sessionId: 1, catalogueRevision: 3 });
    session.events.send({ type: 'data', sessionId: 1, dataRevision: 2 });
    session.events.send({ type: 'data', sessionId: 1, dataRevision: 3 });
    expect(delivered).toHaveLength(1);
    complete(); await setImmediate();
    expect(delivered).toEqual([
        expect.objectContaining({ catalogueRevision: 1 }),
        expect.objectContaining({ catalogueRevision: 3 }),
        expect.objectContaining({ dataRevision: 3 }),
    ]);
    expect(session.events.awaiting).toBeUndefined();
    expect(session.events.outgoing.size).toBe(0);
    expect(socket.close).not.toHaveBeenCalled();
});
