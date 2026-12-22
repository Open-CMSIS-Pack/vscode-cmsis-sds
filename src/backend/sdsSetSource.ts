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
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { SdsFileSource, SdsFileSourceOptions, SdsSetSourceOptions, SourceContext } from './sdsSource';

type Catalogue = ReturnType<SdsFileSource['catalogue']>;
type RequestContext = { signal: AbortSignal };
type Raster = Parameters<SdsFileSource['viewport']>[1];
type Member = { options: SdsFileSourceOptions; streamId: string; scopeId: number; source?: SdsFileSource; previous?: Catalogue; error?: Error };

const canonical = (value: string) => process.platform === 'win32' ? path.normalize(value).toLowerCase() : path.normalize(value);
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const recordingStreamId = (file: string) => hash(canonical(file)) + ':sds';
function fail(message: string, code: 'invalidRequest' | 'unknownTarget' | 'unsupportedFormat' | 'readFailed'): never {
    throw Object.assign(new Error(message), { code });
}
function union(ranges: Array<{ start: number; end: number } | null>) {
    let start = Infinity, end = -Infinity;
    for (const range of ranges) {
        if (range) { start = Math.min(start, range.start); end = Math.max(end, range.end); }
    }
    return start === Infinity ? null : { start, end };
}

/** One explicit host-resolved set; membership never expands from untrusted viewer requests. */
export async function openSdsSetSource(options: SdsSetSourceOptions, context: SourceContext,
    openFile: (options: SdsFileSourceOptions, context: SourceContext) => SdsFileSource | Promise<SdsFileSource>) {
    context.signal.throwIfAborted();
    if (typeof options.identity !== 'string' || !options.identity || options.identity.length > 16384 ||
        (options.title !== undefined && (typeof options.title !== 'string' || !options.title.trim())) ||
        !Array.isArray(options.sources) || options.sources.length < 1) {
        fail('Expected an identified SDS recording set containing at least one source.', 'invalidRequest');
    }
    const names = new Set<string>(), scopes = new Set<number>();
    const members: Member[] = options.sources.map(source => {
        if (!source || typeof source.filePath !== 'string' || !path.isAbsolute(source.filePath) ||
            !['standalone-data-size', 'live-data-size', 'static-numeric', 'static-metadata', 'live-numeric', 'live-metadata'].includes(source.format)) {
            fail('Expected resolved SDS file source options in the recording set.', 'invalidRequest');
        }
        const key = canonical(source.filePath);
        if (names.has(key)) { fail('A recording set cannot contain duplicate file paths.', 'invalidRequest'); }
        names.add(key);
        return { options: source, streamId: recordingStreamId(source.filePath), scopeId: 0 };
    });
    for (const member of [...members].sort((a, b) => a.streamId.localeCompare(b.streamId))) {
        let scopeId = createHash('sha256').update(member.streamId).digest().readUInt32LE(0) || 1;
        while (scopes.has(scopeId)) { scopeId = scopeId === 0xffffffff ? 1 : scopeId + 1; }
        member.scopeId = scopeId;
        scopes.add(scopeId);
    }
    const sourceId = hash(JSON.stringify([options.identity, [...members].sort((a, b) => a.streamId.localeCompare(b.streamId)).map(member => [canonical(member.options.filePath),
        'metadataPath' in member.options ? canonical(member.options.metadataPath) : null]) ]));
    const title = options.title ?? 'SDS recording set';
    const byStream = new Map(members.map(member => [member.streamId, member]));
    const byScope = new Map(members.map(member => [member.scopeId, member]));
    const lifetime = new AbortController();
    const signal = AbortSignal.any([context.signal, lifetime.signal]);
    let revision = 0, initialized = false;
    const initialChanges = new Set<Member>();
    const signalId = (member: Member, local: string) => member.streamId + ':' + local;
    const verify = (expected?: number) => {
        signal.throwIfAborted();
        if (expected !== undefined && expected !== revision) { fail('SDS recording set changed during the request.', 'readFailed'); }
    };
    function localCatalogue(member: Member): Catalogue {
        try {
            if (member.source) { member.previous = member.source.catalogue(); }
        } catch (error) { member.error = error instanceof Error ? error : new Error(String(error)); }
        const previous = member.previous ?? {
            sourceId: 'unavailable', title: path.basename(member.options.filePath), unit: 's', origin: 0, range: null,
            capabilities: [], signals: [], rangeScopes: [], tree: [],
            streams: [{ id: 'sds', label: member.options.streamName ?? path.basename(member.options.filePath), description: undefined, kind: 'values', fields: [], blockCount: undefined }],
        };
        if (!member.error) { return previous as Catalogue; }
        return { ...previous, range: null, streams: previous.streams.map(stream => ({ ...stream, status: 'error', error: member.error!.message,
            start: undefined, end: undefined, blockCount: undefined, diagnostics: [{ severity: 'error', file: member.options.filePath,
                message: member.error!.message, guidance: 'Check this recording and its selected metadata, then reopen the recording set.' }] })) } as Catalogue;
    }
    const correlations = new WeakMap<object, WeakMap<object, boolean>>();
    function asynchronous(left: Member, right: Member) {
        if (left.error || right.error || !left.source || !right.source) { return false; }
        const a = left.source.blockClock(), b = right.source.blockClock();
        if (a.tickFrequency !== b.tickFrequency || !a.records.length || !b.records.length ||
            a.records[0].timestamp > b.records[b.records.length - 1].timestamp ||
            b.records[0].timestamp > a.records[a.records.length - 1].timestamp) { return false; }
        const cache = correlations.get(a.records) ?? new WeakMap<object, boolean>();
        correlations.set(a.records, cache);
        if (!cache.has(b.records)) {
            let i = 0, j = 0, matched = false;
            while (i < a.records.length && j < b.records.length) {
                const delta = a.records[i].timestamp - b.records[j].timestamp;
                if (delta === 0) { matched = true; break; }
                if (delta < 0) { i++; } else { j++; }
            }
            cache.set(b.records, !matched);
        }
        return cache.get(b.records);
    }
    function catalogueFor(selected: Member[]) {
        verify();
        const all = members.map(member => ({ member, catalogue: localCatalogue(member) }));
        const counts = new Map<string, number>();
        for (const { catalogue } of all) { const label = catalogue.streams[0].label; counts.set(label, (counts.get(label) ?? 0) + 1); }
        const labels = new Map(all.map(({ member, catalogue }) => {
            const label = catalogue.streams[0].label;
            return [member, counts.get(label)! > 1 ? `${label} (${path.basename(member.options.filePath)})` : label];
        }));
        const selectedMembers = new Set(selected);
        const catalogues = all.filter(entry => selectedMembers.has(entry.member));
        const memberSignals = new Map(catalogues.map(({ member, catalogue }) => [member, catalogue.signals.map(field => ({ ...field,
            id: signalId(member, field.id), streamId: member.streamId, rangeScopeIds: [member.scopeId] }))]));
        const signals = [...memberSignals.values()].flat();
        const streams = catalogues.flatMap(({ member, catalogue }, index) => catalogue.streams.map(stream => ({ ...stream,
            asynchronousWith: catalogues.slice(0, index).filter(other =>
                catalogue.range && other.catalogue.range && asynchronous(member, other.member)).map(other => other.member.streamId),
            id: member.streamId, label: labels.get(member)!,
            ...(stream.vector3D ? { vector3D: { ...stream.vector3D, inputs: stream.vector3D.inputs.map(id => signalId(member, id)) } } : {}), fields: stream.fields.map(field => ({ ...field,
                ...(field.signalId ? { signalId: signalId(member, field.signalId) } : {}) })) })));
        const rangeScopes = catalogues.flatMap(({ member, catalogue }) => catalogue.rangeScopes.map(scope => ({ ...scope,
            id: member.scopeId, streamId: member.streamId })));
        return { sourceId, title, unit: 's', origin: 0, range: union(catalogues.map(entry => entry.catalogue.range)),
            capabilities: [...new Set(catalogues.flatMap(entry => entry.catalogue.capabilities))], streams, signals, rangeScopes,
            diagnostics: streams.flatMap(stream => 'diagnostics' in stream ? stream.diagnostics ?? [] : []),
            tree: selected.map(member => ({ id: member.streamId, kind: 'group', label: labels.get(member)!,
                children: memberSignals.get(member)!.filter(field => !field.infoOnly).map(field => ({ ...field, kind: 'signal' })) })) };
    }
    function select(ids: unknown): Member[] {
        verify();
        if (ids === undefined) { return members; }
        if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) { fail('Expected an array of stream IDs.', 'invalidRequest'); }
        return [...new Set(ids)].map(id => {
            const member = byStream.get(id);
            if (!member) { fail('Unknown SDS recording-set stream.', 'unknownTarget'); }
            return member;
        });
    }
    function stream(id: unknown): Member {
        verify();
        if (typeof id !== 'string' || !byStream.has(id)) { fail('Unknown SDS recording-set stream.', 'unknownTarget'); }
        return byStream.get(id)!;
    }
    function field(id: unknown) {
        verify();
        if (typeof id !== 'string') { fail('Unknown SDS recording-set signal.', 'unknownTarget'); }
        const separator = id.indexOf(':sds:');
        const member = separator < 0 ? undefined : byStream.get(id.slice(0, separator + 4));
        if (!member) { fail('Unknown SDS recording-set signal.', 'unknownTarget'); }
        return { member, local: id.slice(member.streamId.length + 1) };
    }
    function source(member: Member) {
        verify();
        const catalogue = localCatalogue(member);
        const error = catalogue.streams.find(stream => 'status' in stream && stream.status === 'error');
        if (member.error || !member.source || error) {
            const diagnostic = error && 'diagnostics' in error ? error.diagnostics?.[0]?.message : undefined;
            fail(member.error?.message ?? diagnostic ?? 'SDS recording-set stream is unavailable.', 'readFailed');
        }
        return member.source;
    }
    try {
        for (const member of members) {
            signal.throwIfAborted();
            try {
                member.source = await openFile(member.options, { signal, notify: async (event, payload) => {
                    if (signal.aborted) { return; }
                    if (event === 'data') { revision++; }
                    if (!initialized) { initialChanges.add(member); return; }
                    await context.notify(event, event === 'data' ? { ...payload, streamId: member.streamId, scope: 'stream' } : undefined);
                } });
                signal.throwIfAborted();
            } catch (error) {
                signal.throwIfAborted();
                member.error = error instanceof Error ? error : new Error(String(error));
            }
        }
        initialized = true;
        if (initialChanges.size) { await context.notify('catalogue'); }
    } catch (error) {
        lifetime.abort();
        await Promise.allSettled(members.map(member => member.source?.dispose()));
        throw error;
    }
    return {
        catalogue: () => catalogueFor(members),
        fit(params: { streamIds?: unknown }) {
            const selected = select(params.streamIds);
            return union(selected.map(member => source(member).fit({ streamIds: ['sds'] })));
        },
        navigate(params: { time?: unknown; streamIds?: unknown; mode?: unknown }) {
            if (typeof params.time !== 'number' || !Number.isFinite(params.time) || !['previous', 'next'].includes(String(params.mode))) {
                fail('Expected a finite time and previous or next navigation.', 'invalidRequest');
            }
            let time: number | undefined;
            for (const member of select(params.streamIds)) {
                const value = source(member).navigate({ ...params, streamIds: ['sds'] });
                if (value) { time = time === undefined ? value.time : (params.mode === 'previous' ? Math.max(time, value.time) : Math.min(time, value.time)); }
            }
            return time === undefined ? null : { time };
        },
        async transition(params: Parameters<SdsFileSource['transition']>[0], context: RequestContext) {
            const expected = revision, { member, local } = field(params.signalId);
            const result = await source(member).transition({ ...params, signalId: local }, context);
            verify(expected); context.signal.throwIfAborted(); return result;
        },
        timeSlot(params: Parameters<SdsFileSource['timeSlot']>[0]) {
            const member = typeof params.scopeId === 'number' ? byScope.get(params.scopeId) : undefined;
            if (!member) { fail('Unknown SDS recording-set range scope.', 'unknownTarget'); }
            return source(member).timeSlot({ ...params, scopeId: 1 });
        },
        cursor(params: { signalId?: unknown; time?: unknown }) {
            const { member, local } = field(params.signalId);
            const result = source(member).cursor({ ...params, signalId: local });
            return result && { ...result, signalId: signalId(member, local) };
        },
        inspect(params: Parameters<SdsFileSource['inspect']>[0]) {
            const member = stream(params.streamId);
            const result = source(member).inspect({ ...params, streamId: 'sds' });
            return result && { ...result, streamId: member.streamId };
        },
        async media(params: Parameters<SdsFileSource['media']>[0], context: RequestContext) {
            const expected = revision, member = stream(params.streamId);
            const result = await source(member).media({ ...params, streamId: 'sds' }, context);
            verify(expected); context.signal.throwIfAborted(); return result;
        },
        async statistics(params: Parameters<SdsFileSource['statistics']>[0], context: RequestContext) {
            const expected = revision, { member, local } = field(params.signalId);
            const result = await source(member).statistics({ ...params, signalId: local }, context);
            verify(expected); context.signal.throwIfAborted(); return result;
        },
        async readAnalysisSamples(params: Parameters<SdsFileSource['readAnalysisSamples']>[0], context: RequestContext) {
            const expected = revision, { member, local } = field(params.signalId);
            const result = await source(member).readAnalysisSamples({ ...params, signalId: local }, context);
            verify(expected); context.signal.throwIfAborted(); return result;
        },
        async viewport(trace: Parameters<SdsFileSource['viewport']>[0], raster: Raster, context: RequestContext) {
            const expected = revision, { member, local } = field(trace.signalId);
            const result = await source(member).viewport({ ...trace, signalId: local }, raster, context);
            verify(expected); context.signal.throwIfAborted(); return result;
        },
        async ranges(scope: number, raster: Raster, context: RequestContext) {
            const expected = revision, member = byScope.get(scope);
            if (!member) { fail('Unknown SDS recording-set range scope.', 'unknownTarget'); }
            const result = await source(member).ranges(1, raster, context);
            verify(expected); context.signal.throwIfAborted(); return result;
        },
        snapshot(_raster: Raster, context: RequestContext) {
            context.signal.throwIfAborted();
            const expected = revision;
            const read = this;
            return {
                async viewport(...args: Parameters<typeof read.viewport>) { verify(expected); const result = await read.viewport(...args); verify(expected); return result; },
                async ranges(...args: Parameters<typeof read.ranges>) { verify(expected); const result = await read.ranges(...args); verify(expected); return result; },
                async readAnalysisSamples(...args: Parameters<typeof read.readAnalysisSamples>) { verify(expected); const result = await read.readAnalysisSamples(...args); verify(expected); return result; },
            };
        },
        async exportCapture(params: { streamIds?: unknown; measurementsOnly?: unknown } = {}, context: RequestContext) {
            context.signal.throwIfAborted();
            if (params.measurementsOnly !== undefined && params.measurementsOnly !== false) { fail('Measurement-only exports are not supported.', 'unsupportedFormat'); }
            const expected = revision, selected = select(params.streamIds);
            const captured = [];
            let bytes = 0, observations = 0, encodedBytes = 0;
            const count = (value: unknown): number => Array.isArray(value) ? value.reduce((sum, item) => sum + count(item), 0) :
                value !== null && typeof value === 'object' ? Object.values(value).reduce<number>((sum, item) => sum + count(item), 0) : 1;
            for (const member of selected) {
                context.signal.throwIfAborted();
                const capture = await source(member).exportCapture({ measurementsOnly: params.measurementsOnly }, context);
                verify(expected);
                for (const item of capture.streams) {
                    const blocks = item.blocks as Array<{ size: number; header?: unknown; records?: unknown; frames?: unknown[] }>;
                    const fields = item.signals as Array<{ id: string; streamId: string; rangeScopeIds: number[]; samples: unknown[] }>;
                    bytes += blocks.reduce((sum, block) => sum + 8 + block.size, 0);
                    observations += item.kind === 'audio' ? fields.reduce((sum, field) => sum + field.samples.length, 0) :
                        item.kind === 'image' ? blocks.reduce((sum, block) => sum + (block.frames?.length ?? 0), 0) :
                            blocks.reduce((sum, block) => sum + count(block.header ?? {}) + count(block.records ?? []), 0);
                    if (bytes > 4 * 1024 * 1024 || observations > 262144) { fail('SDS recording-set capture exceeds the 4 MiB source or 262144-observation limit.', 'unsupportedFormat'); }
                    encodedBytes += Buffer.byteLength(JSON.stringify(item));
                    if (encodedBytes > 8 * 1024 * 1024) { fail('SDS recording-set capture exceeds the 8 MiB JSON limit.', 'unsupportedFormat'); }
                    captured.push({ ...item, id: member.streamId, label: path.basename(member.options.filePath),
                        signals: fields.map(field => ({ ...field, id: signalId(member, field.id), streamId: member.streamId, rangeScopeIds: [member.scopeId] })) });
                }
            }
            const catalogue = catalogueFor(selected);
            // Later members may yield while an earlier static file changes: revalidate every included source.
            for (const member of selected) { source(member); }
            const labels = new Map(catalogue.streams.map(stream => [stream.id, stream.label]));
            const capture = { sdsProfile: 'local-v1', label: title, unit: 's', start: catalogue.range?.start ?? 0, end: catalogue.range?.end ?? 0,
                catalogue, streams: captured.map(item => ({ ...item, label: labels.get(item.id)! })), tags: [] };
            if (Buffer.byteLength(JSON.stringify(capture)) > 8 * 1024 * 1024) { fail('SDS recording-set capture exceeds the 8 MiB JSON limit.', 'unsupportedFormat'); }
            verify(expected); context.signal.throwIfAborted(); return capture;
        },
        async finalize() {
            const live = members.flatMap(member => member.source && 'finalize' in member.source ? [member.source] : []);
            if (!live.length) { fail('This recording set does not support live finalization.', 'unsupportedFormat'); }
            const results = await Promise.allSettled(live.map(source => source.finalize()));
            for (const result of results) { if (result.status === 'rejected') { throw result.reason; } }
        },
        async dispose() { lifetime.abort(); await Promise.all(members.map(member => member.source?.dispose())); },
    };
}
