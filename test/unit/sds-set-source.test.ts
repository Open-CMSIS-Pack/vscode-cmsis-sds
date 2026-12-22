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
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openSource, openFileSource, type SdsFileSourceOptions, type SdsSetSourceOptions } from '../../src/backend/sdsSource';
import { openSdsSetSource } from '../../src/backend/sdsSetSource';

const require = createRequire(import.meta.url);
const { RecordingSnapshot } = require('../../src/backend/report-runtime/examples/backends/viewer-backend/recording.js');
const cleanup: Array<() => void | Promise<void>> = [];
const context = () => ({ signal: new AbortController().signal, notify: async () => {} });
function block(tick: number, payload: Buffer) {
    const bytes = Buffer.alloc(8 + payload.length);
    bytes.writeUInt32LE(tick); bytes.writeUInt32LE(payload.length, 4); payload.copy(bytes, 8); return bytes;
}
async function fixture(live = false, notify = async (_event: string, _payload?: unknown) => {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-set-'));
    cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const sources: SdsFileSourceOptions[] = ['a.rock.0.sds', 'b.rock.0.p.sds'].map(name => ({ filePath: path.join(dir, name),
        metadataPath: path.join(dir, name[0] + '.sds.yml'), format: live ? 'live-numeric' : 'static-numeric', streamName: 'Configured stream' }));
    for (const [index, source] of sources.entries()) {
        fs.writeFileSync(source.filePath, Buffer.concat([block(index * 1000, Buffer.from([index + 1, index + 5])), block(3000, Buffer.alloc(0))]));
        if ('metadataPath' in source) {
            fs.writeFileSync(source.metadataPath,
                'sds:\n  sample-frequency: 1000\n  content:\n    - {value: reading, type: uint8_t}\n');
        }
    }
    const options: SdsSetSourceOptions = { format: 'recording-set', identity: JSON.stringify([dir, 'rock.0']), title: 'rock.0', sources };
    const source = await openSource(options, { ...context(), notify });
    cleanup.push(() => source.dispose());
    return { source, sources, options, dir };
}
afterEach(async () => { for (const dispose of cleanup.splice(0).reverse()) { await dispose(); } vi.useRealTimers(); });

describe('SDS recording-set source', () => {
    it.each(['header', 'payload', 'layout'] as const)('D9 retains only the verified prefix after a bad %s', async kind => {
        const { sources, options, dir } = await fixture();
        const file = sources[0].filePath;
        const prefix = block(10, Buffer.from([3, 0]));
        const damaged = block(14, Buffer.from([9, 0]));
        const tail = kind === 'layout' ? Buffer.concat([block(14, Buffer.from([9])), block(18, Buffer.from([12, 0]))]) :
            damaged.subarray(0, kind === 'header' ? 3 : 9);
        const original = Buffer.concat([prefix, tail]);
        fs.writeFileSync(file, original);
        fs.writeFileSync(path.join(dir, 'a.sds.yml'), 'sds:\n  sample-frequency: 1000\n  content:\n    - {value: reading, type: uint16_t}\n');
        const source = await openSource({ ...options, sources: sources.map(s => ({ ...s, preview: true })) }, context());
        cleanup.push(() => source.dispose());
        const [a, b] = source.catalogue().streams;
        expect(a).toMatchObject({ diagnostics: [{ severity: 'error', file, byteOffset: 10,
            ...(kind !== 'header' && { timeslot: 14 }), message: expect.stringMatching(/header|payload/),
            guidance: expect.stringMatching(kind === 'layout' ? /producer/ : /recapture/) }] });
        expect(source.inspect({ streamId: a.id, time: 0.01 })).toMatchObject({ records: [{ reading: 3 }] });
        expect(source.navigate({ streamIds: [a.id], time: 0.01, mode: 'next' })).toBeNull();
        expect(source.inspect({ streamId: b.id, time: 1 })).toMatchObject({ records: [{ reading: 2 }, { reading: 6 }] });
        await expect(source.exportCapture({}, context())).rejects.toMatchObject({ code: 'readFailed' });
        expect(fs.readFileSync(file)).toEqual(original);
    });

    it('D9 keeps a standalone preview visible and attributes malformed metadata to the YAML file', async () => {
        const { sources, dir } = await fixture();
        const file = path.join(dir, 'a.sds.yml');
        fs.writeFileSync(file, 'sds: [');
        const source = await openFileSource({ ...sources[0], preview: true }, context());
        cleanup.push(() => source.dispose());
        expect(source.catalogue().streams[0]).toMatchObject({ status: 'error', diagnostics: [
            { severity: 'error', file, message: expect.stringContaining('a.sds.yml'), guidance: expect.stringContaining('schema') },
        ] });
        await expect(source.exportCapture({}, context())).rejects.toMatchObject({ code: 'readFailed' });
    });

    it('isolates same-named signals and scopes, routes exact inspection/graphs, and selects union bounds/navigation', async () => {
        const { source } = await fixture();
        const catalogue = source.catalogue();
        expect(catalogue).toMatchObject({ title: 'rock.0', range: { start: 0, end: 3 }, streams: [
            { label: 'Configured stream (a.rock.0.sds)', blockCount: 2 }, { label: 'Configured stream (b.rock.0.p.sds)', blockCount: 2 }], tree: [{ kind: 'group' }, { kind: 'group' }] });
        expect(new Set(catalogue.signals.map(signal => signal.id)).size).toBe(2);
        expect(new Set(catalogue.rangeScopes.map(scope => scope.id)).size).toBe(2);
        const [a, b] = catalogue.streams, [sa, sb] = catalogue.signals;
        expect(source.cursor({ signalId: sa.id, time: 0 })).toMatchObject({ signalId: sa.id, value: 1 });
        expect(source.cursor({ signalId: sb.id, time: 1 })).toMatchObject({ signalId: sb.id, value: 2 });
        expect(source.inspect({ streamId: b.id, time: 1, recordOffset: 1, recordLimit: 1 })).toMatchObject({ streamId: b.id,
            blockCount: 2, recordCount: 2, recordOffset: 1, records: [{ reading: 6 }] });
        expect(source.fit({ streamIds: [b.id] })).toEqual({ start: 1, end: 3 });
        expect(source.fit({ streamIds: [] })).toBeNull();
        expect(source.navigate({ streamIds: [a.id, b.id], time: 0, mode: 'next' })).toEqual({ time: 1 });
        expect(source.navigate({ streamIds: [a.id], time: 0, mode: 'next' })).toEqual({ time: 3 });
        expect(source.navigate({ time: 4, mode: 'previous' })).toEqual({ time: 3 });
        const raster = { start: 0, end: 4, t0: 0, dt: 0.1, width: 40 };
        const bGraph = await source.viewport({ signalId: sb.id }, raster, context());
        expect(bGraph).toMatchObject({ points: [{ x: 10, min: 2, max: 6 }] });
        const bRanges = await source.ranges(catalogue.rangeScopes[1].id, raster, context());
        expect(bRanges.some(range => range.x1 === 10 && range.what === 0x17)).toBe(true);
        expect(await source.readAnalysisSamples({ signalId: sb.id, limit: 10 }, context())).toEqual([{ time: 1, value: 2 }, { time: 1.001, value: 6 }]);
        expect(await source.statistics({ signalId: sb.id }, context())).toEqual({ count: 2, min: 2, max: 6, mean: 4 });
    });

    it('retains unique configured labels and keeps collision labels identical in selected exports', async () => {
        const { source, options } = await fixture();
        const catalogue = source.catalogue();
        const selected = await source.exportCapture({ streamIds: [catalogue.streams[0].id] }, context());
        expect(selected.streams[0].label).toBe(catalogue.streams[0].label);
        expect(selected.catalogue.tree[0].label).toBe(catalogue.streams[0].label);
        const unique = await openSource({ ...options, sources: options.sources.map((source, i) => ({ ...source, streamName: i ? 'Pressure' : 'Temperature' })) }, context());
        cleanup.push(() => unique.dispose());
        expect(unique.catalogue().streams.map(stream => stream.label)).toEqual(['Temperature', 'Pressure']);
    });

    it.each(['../../src/backend/viewer-rpc/protocol.js', '../../src/backend/report-runtime/examples/backends/viewer-backend/protocol.js'])(
        'retains array-only group scopes and round-trips maximum unsigned range handles through %s', async modulePath => {
            const protocol = require(modulePath);
            const { options, sources } = await fixture();
            if (!('metadataPath' in sources[0])) { throw new Error('Expected metadata'); }
            fs.writeFileSync(sources[0].metadataPath, 'sds:\n  sample-frequency: 1000\n  content:\n    - {value: array, type: uint8_t, dim-x: 2}\n');
            const source = await openSource(options, context()); cleanup.push(() => source.dispose());
            const catalogue = source.catalogue(), stream = catalogue.streams[0];
            const selected = protocol.catalogueForSelection(catalogue, undefined, new Set([stream.id]));
            expect(selected.signals).toEqual([]);
            expect(selected.streams).toHaveLength(1);
            expect(selected.streams[0].fields).toMatchObject([{ name: 'array' }]);
            expect(selected.rangeScopes).toEqual([catalogue.rangeScopes[0]]);
            expect(protocol.catalogueForSelection(catalogue, [], new Set()).rangeScopes).toEqual([]);
            const { decodeBlock } = require('cmsis-timeline-ui');
            for (const scope of [0x80000000, 0xffffffff]) {
                const request = { version: '1.0', sourceId: catalogue.sourceId, sessionId: 1, requestId: 1, viewportRevision: 1,
                    start: 0, end: 1, t0: 0, dt: 1, width: 1, traces: [], rangeScopeIds: [scope] };
                protocol.validateViewport(request, 1, catalogue.sourceId);
                const block = protocol.encodeRanges(request, scope, 1, [{ x1: 0, x2: 0, what: 0x17 }]);
                expect(decodeBlock(block.buffer, request, new Map())).toMatchObject({ kind: 2, target: scope, ranges: [{ x: 0, end: 0, what: 0x17 }] });
            }
        },
    );

    it('includes more than 64 small channels without dropping catalogue, navigation, or export members', async () => {
        const { options, dir } = await fixture();
        const sources: SdsFileSourceOptions[] = Array.from({ length: 65 }, (_, i) => {
            const filePath = path.join(dir, `channel${i}.0.sds`);
            fs.writeFileSync(filePath, block(i * 1000, Buffer.from([i])));
            return { filePath, format: 'standalone-data-size' };
        });
        const source = await openSource({ ...options, sources }, context()); cleanup.push(() => source.dispose());
        const catalogue = source.catalogue();
        expect(catalogue.streams).toHaveLength(65);
        expect(catalogue.signals).toHaveLength(65);
        expect(catalogue.tree).toHaveLength(65);
        expect(new Set(catalogue.rangeScopes.map(scope => scope.id)).size).toBe(65);
        expect(source.fit({})).toEqual({ start: 0, end: 64 });
        expect(source.navigate({ time: 63, mode: 'next' })).toEqual({ time: 64 });
        expect(source.cursor({ signalId: catalogue.signals[64].id, time: 64 })).toMatchObject({ value: 1 });
        expect((await source.exportCapture({}, context())).streams).toHaveLength(65);
    });

    it('preserves identity across member order and distinguishes membership/configuration identities', async () => {
        const { source, options } = await fixture();
        const reversed = await openSource({ ...options, sources: [...options.sources].reverse() }, context());
        const other = await openSource({ ...options, identity: 'another-project' }, context());
        const subset = await openSource({ ...options, sources: options.sources.slice(0, 1) }, context());
        cleanup.push(() => reversed.dispose(), () => other.dispose(), () => subset.dispose());
        expect(reversed.catalogue().sourceId).toBe(source.catalogue().sourceId);
        expect(new Set(reversed.catalogue().signals.map(signal => signal.id))).toEqual(new Set(source.catalogue().signals.map(signal => signal.id)));
        expect(other.catalogue().sourceId).not.toBe(source.catalogue().sourceId);
        expect(subset.catalogue().sourceId).not.toBe(source.catalogue().sourceId);
    });

    it('exports all members with original observations and preserves selected-stream offline parity', async () => {
        const { source } = await fixture();
        const catalogue = source.catalogue();
        const capture = await source.exportCapture({}, context());
        expect(capture.streams).toHaveLength(2);
        const snapshot = new RecordingSnapshot(capture);
        for (const signal of catalogue.signals) {
            expect(snapshot.readAnalysisSamples({ signalId: signal.id, limit: 10 }).map(({ time, value }: { time: number; value: number }) => ({ time, value })))
                .toEqual(await source.readAnalysisSamples({ signalId: signal.id, limit: 10 }, context()));
            expect(snapshot.statistics({ signalId: signal.id })).toEqual(await source.statistics({ signalId: signal.id }, context()));
        }
        for (const stream of catalogue.streams) {
            expect(snapshot.inspect({ streamId: stream.id, time: 2, recordOffset: 0, recordLimit: 1 }))
                .toMatchObject(source.inspect({ streamId: stream.id, time: 2, recordOffset: 0, recordLimit: 1 })!);
        }
        const selected = await source.exportCapture({ streamIds: [catalogue.streams[1].id] }, context());
        expect(selected.streams).toHaveLength(1);
        expect(selected.catalogue.signals).toHaveLength(1);
        expect(selected.catalogue.rangeScopes).toHaveLength(1);
        expect(selected).toMatchObject({ start: 1, end: 3 });
        expect(new RecordingSnapshot(selected).fit({})).toEqual(source.fit({ streamIds: [catalogue.streams[1].id] }));
    });

    it('keeps a missing or invalid member identifiable, serves healthy siblings, and never exports a partial success', async () => {
        const { options, sources } = await fixture();
        fs.unlinkSync(sources[1].filePath);
        const source = await openSource(options, context());
        cleanup.push(() => source.dispose());
        const catalogue = source.catalogue();
        expect(catalogue.streams).toHaveLength(2);
        expect(catalogue.streams[1]).toMatchObject({ status: 'error', error: expect.any(String), label: 'Configured stream (b.rock.0.p.sds)', diagnostics: [{ severity: 'error' }] });
        expect(catalogue.streams[1].blockCount).toBeUndefined();
        expect(source.cursor({ signalId: catalogue.signals[0].id, time: 0 })).toMatchObject({ value: 1 });
        expect(() => source.inspect({ streamId: catalogue.streams[1].id, time: 1 })).toThrow();
        expect(() => source.fit({})).toThrow();
        await expect(source.exportCapture({}, context())).rejects.toMatchObject({ code: 'readFailed' });
        expect((await source.exportCapture({ streamIds: [catalogue.streams[0].id] }, context())).streams).toHaveLength(1);
    });

    it('maps live notifications to their stream and rejects set snapshots superseded by another member', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const events: Array<{ event: string; payload?: unknown }> = [];
        let changed = () => {};
        const { source, sources } = await fixture(true, async (event, payload) => { events.push({ event, payload }); if (event === 'catalogue') { changed(); } });
        const catalogue = source.catalogue();
        const raster = { start: 0, end: 5, t0: 0, dt: 0.1, width: 50 };
        if (!('snapshot' in source)) { throw new Error('Expected recording-set snapshots'); }
        const snapshot = source.snapshot(raster, context());
        const notified = new Promise<void>(resolve => { changed = resolve; });
        fs.appendFileSync(sources[1].filePath, block(4000, Buffer.from([9])));
        await vi.advanceTimersByTimeAsync(250); await notified;
        expect(events.find(entry => entry.event === 'data')?.payload).toMatchObject({ appendOnly: true, scope: 'stream',
            streamId: catalogue.streams[1].id, range: { start: 1, end: 4 } });
        await expect(snapshot.viewport({ signalId: catalogue.signals[0].id }, raster, context())).rejects.toMatchObject({ code: 'readFailed' });
        expect(source.fit({})).toEqual({ start: 0, end: 4 });
        expect(source.catalogue().streams[1].blockCount).toBe(3);
    });

    it('isolates live metadata errors/recovery and finalizes every member with scoped resets', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const events: Array<{ event: string; payload?: unknown }> = [];
        let changed = () => {};
        const { source, sources } = await fixture(true, async (event, payload) => { events.push({ event, payload }); if (event === 'catalogue') { changed(); } });
        const catalogue = source.catalogue(), member = sources[1];
        if (!('metadataPath' in member)) { throw new Error('Expected metadata'); }
        const metadata = fs.readFileSync(member.metadataPath);
        const refresh = async (mutate: () => void) => {
            const notified = new Promise<void>(resolve => { changed = resolve; }); mutate();
            await vi.advanceTimersByTimeAsync(250); await notified;
        };
        await refresh(() => fs.unlinkSync(member.metadataPath));
        expect(source.catalogue().streams[1]).toMatchObject({ id: catalogue.streams[1].id, status: 'error' });
        expect(events.find(entry => entry.event === 'data')?.payload).toMatchObject({ resetPlayback: true, scope: 'stream', streamId: catalogue.streams[1].id });
        expect(source.cursor({ signalId: catalogue.signals[0].id, time: 0 })).toMatchObject({ value: 1 });
        await expect(source.exportCapture({}, context())).rejects.toMatchObject({ code: 'readFailed' });
        await refresh(() => fs.writeFileSync(member.metadataPath, metadata));
        expect(source.catalogue().streams[1]).not.toHaveProperty('status');
        expect(source.catalogue().streams[1]).not.toHaveProperty('error');
        expect(source.catalogue().diagnostics).toEqual([]);
        expect((await source.exportCapture({}, context())).streams).toHaveLength(2);
        fs.appendFileSync(member.filePath, Buffer.from([1]));
        if (!('finalize' in source)) { throw new Error('Expected finalization'); }
        await expect(source.finalize()).rejects.toMatchObject({ code: 'readFailed' });
        expect(events.filter(entry => entry.event === 'data').at(-1)?.payload).toMatchObject({ resetPlayback: true, scope: 'stream', streamId: catalogue.streams[1].id });
        expect(vi.getTimerCount()).toBe(0);
    });

    it('rejects a static member changed while a later member exports', async () => {
        const { options, sources } = await fixture();
        const source = await openSdsSetSource(options, context(), async (options, context) => {
            const reader = await openFileSource(options, context);
            const capture = reader.exportCapture.bind(reader);
            return { ...reader, async exportCapture(...args: Parameters<typeof capture>) {
                const result = await capture(...args);
                if (options.filePath === sources[1].filePath) { fs.writeFileSync(sources[0].filePath, block(0, Buffer.from([99]))); }
                return result;
            } };
        });
        cleanup.push(() => source.dispose());
        await expect(source.exportCapture({}, context())).rejects.toMatchObject({ code: 'readFailed' });
        expect(source.catalogue().streams[0]).toMatchObject({ status: 'error' });
    });

    it('rejects foreign targets, duplicate members, cancellation and aggregate export budgets', async () => {
        const { source, options, dir } = await fixture();
        expect(() => source.inspect({ streamId: 'sds', time: 0 })).toThrow();
        expect(() => source.cursor({ signalId: 'content:reading', time: 0 })).toThrow();
        await expect(source.ranges(0, { start: 0, end: 1, t0: 0, dt: 1, width: 1 }, context())).rejects.toMatchObject({ code: 'unknownTarget' });
        await expect(source.exportCapture({ streamIds: ['sds'] }, context())).rejects.toMatchObject({ code: 'unknownTarget' });
        await expect(source.exportCapture({ streamIds: [], measurementsOnly: true }, context())).rejects.toMatchObject({ code: 'unsupportedFormat' });
        await expect(openSource({ ...options, sources: [options.sources[0], options.sources[0]] }, context())).rejects.toMatchObject({ code: 'invalidRequest' });
        const aborted = new AbortController(); aborted.abort();
        await expect(source.exportCapture({}, { signal: aborted.signal })).rejects.toThrow();
        const bigSources: SdsFileSourceOptions[] = ['large.0.sds', 'large.0.p.sds'].map(name => ({ format: 'standalone-data-size', filePath: path.join(dir, name) }));
        for (const member of bigSources) { fs.writeFileSync(member.filePath, block(0, Buffer.alloc(2200000))); }
        const big = await openSource({ ...options, sources: bigSources }, context()); cleanup.push(() => big.dispose());
        await expect(big.exportCapture({}, context())).rejects.toMatchObject({ code: 'unsupportedFormat' });
    });

    it.each([1, 2])('cleans up members when startup is cancelled with %s configured files', async count => {
        const { options } = await fixture();
        const controller = new AbortController(), dispose = vi.fn();
        const open = vi.fn(async () => { controller.abort(); return { dispose } as never; });
        await expect(openSdsSetSource({ ...options, sources: options.sources.slice(0, count) }, { signal: controller.signal, notify: async () => {} }, open)).rejects.toThrow();
        expect(open).toHaveBeenCalledOnce(); expect(dispose).toHaveBeenCalledOnce();
    });
});
