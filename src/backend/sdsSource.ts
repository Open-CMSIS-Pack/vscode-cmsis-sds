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
import fs from 'node:fs';
import path from 'node:path';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { decodeRecordFrame, indexSdsRecords, scanSdsRecordIndex, sdsFrameTimestamp } from '../sds/parser';
import { LiveSdsIndex, readLiveSdsIndex } from './sdsLiveIndex';
import { readSdsLayout } from './sdsNumericLayout';
import { sdsDataTypeSize } from '../sds/types';
import { maxRasterBytes, previewSize, rasterPng, rasterLuma } from './sdsRaster';
import { openSdsSetSource } from './sdsSetSource';
import { readSpeechPrompts, type SpeechPrompt } from './sdsSpeechPrompts';

const streamId = 'sds';
const rangeScopeId = 1;
const maxStaticRecords = 524288;
const maxBlockBytes = 256 * 1024;
const maxInspectionValues = 16384;
const maxAudioBytes = 1024 * 1024;
const maxViewportObservations = 256 * 1024;
const maxViewportPayloadBytes = 8 * 1024 * 1024;
const imageSignalId = 'image';
const speechSignalId = 'info:speech-prompts';

export type SdsFileSourceOptions = { preview?: true; filePath: string; streamName?: string; metadir?: string } & (
    { format: 'standalone-data-size' | 'live-data-size' } |
    { format: 'static-numeric' | 'static-metadata' | 'live-numeric' | 'live-metadata'; metadataPath: string }
);

export interface SdsSetSourceOptions {
    format: 'recording-set';
    identity: string;
    title?: string;
    sources: SdsFileSourceOptions[];
}
export type SdsSourceOptions = SdsFileSourceOptions | SdsSetSourceOptions;
export type SdsFileSource = Awaited<ReturnType<typeof openFileSource>>;

interface Field {
    name: string;
    unit: string | undefined;
    signalId: string;
    section: 'header' | 'content';
    descriptor?: ReturnType<typeof readSdsLayout>['content']['fields'][number]['descriptor'];
    byteOffset: number;
}

export interface StreamDiagnostic {
    severity: 'error' | 'warning' | 'info';
    message: string;
    file?: string;
    byteOffset?: number;
    timeslot?: number;
    guidance?: string;
}

interface Context {
    signal: AbortSignal;
}

export interface Raster {
    t0: number;
    dt: number;
    width: number;
    start: number;
    end: number;
    includeTimeSlots?: boolean;
}

export interface Point {
    x: number;
    min: number;
    max: number;
    next: number;
}

function fail(message: string, code: 'invalidRequest' | 'unknownTarget' | 'unsupportedFormat' | 'readFailed'): never {
    throw Object.assign(new Error(message), { code });
}

function requireTime(time: unknown): number {
    if (typeof time !== 'number' || !Number.isFinite(time)) {
        fail('Expected a finite time in seconds.', 'invalidRequest');
    }
    return time;
}

function requireSelection(ids: unknown): boolean {
    if (ids === undefined) { return true; }
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) {
        fail('Expected an array of stream IDs.', 'invalidRequest');
    }
    if (ids.some(id => id !== streamId)) { fail('Unknown SDS stream.', 'unknownTarget'); }
    return ids.length > 0;
}

export type SourceContext = Context & { notify(event: 'catalogue' | 'data', payload?: { range?: { start: number; end: number }; resetPlayback?: boolean; appendOnly?: boolean; streamId?: string; scope?: 'stream' }): Promise<void> };

export function openSource(options: SdsSourceOptions, context: SourceContext) {
    return options?.format === 'recording-set' ? openSdsSetSource(options, context, openFileSource) : openFileSource(options, context);
}

export async function openFileSource(options: SdsFileSourceOptions, context: SourceContext) {
    context.signal.throwIfAborted();
    if ((options?.format !== 'standalone-data-size' && options?.format !== 'static-numeric' &&
        options?.format !== 'static-metadata' && options?.format !== 'live-data-size' &&
        options?.format !== 'live-numeric' && options?.format !== 'live-metadata') ||
        typeof options.filePath !== 'string' || !path.isAbsolute(options.filePath)) {
        fail('Expected a supported SDS source format and an absolute recording path.', 'invalidRequest');
    }
    const { streamName, metadir } = options;
    if (metadir !== undefined && (typeof metadir !== 'string' || !path.isAbsolute(metadir))) {
        fail('Expected an absolute SDS metadata directory.', 'invalidRequest');
    }
    if (streamName !== undefined && (typeof streamName !== 'string' || !streamName.trim())) {
        fail('Expected a nonempty configured SDS stream name.', 'invalidRequest');
    }

    const filePath = path.normalize(options.filePath);
    if (options.format === 'live-data-size') { return openLiveSource(filePath, streamName, context, undefined, metadir, options.preview); }
    if (options.format === 'live-numeric' || options.format === 'live-metadata') {
        requireMetadataPath(options.metadataPath);
        return openLiveSource(filePath, streamName, context, () => {
            const layout = loadLayout(options.metadataPath, filePath, true);
            if ((layout.audio || layout.raster) && options.format === 'live-numeric') {
                fail('Expected a numeric SDS layout.', 'unsupportedFormat');
            }
            return layout;
        }, metadir, options.preview);
    }
    try {
        return await openStaticSource(options, filePath, context);
    } catch (cause) {
        context.signal.throwIfAborted();
        if (!options.preview) { throw cause; }
        return createReader(filePath, streamName, [], undefined, undefined, undefined, [], fileDiagnostic(filePath, cause));
    }
}

function fileDiagnostic(filePath: string, cause: unknown): StreamDiagnostic {
    const metadata = cause instanceof Error && 'diagnosticFile' in cause && typeof cause.diagnosticFile === 'string' ? cause.diagnosticFile : undefined;
    const guidance = metadata ? 'Check the metadata path and permissions. Correct the indicated YAML field using sds.schema.json.' :
        'Check the recording path, work directory and file permissions, then reopen the recording.';
    return { severity: 'error', file: metadata ?? filePath, guidance, message: cause instanceof Error ? cause.message : String(cause) };
}

function previewIndex(filePath: string) {
    const fd = fs.openSync(filePath, 'r');
    try {
        const { records, pendingTail, next } = scanSdsRecordIndex(fd, undefined, maxStaticRecords);
        if (!pendingTail) { return { records }; }
        const { kind, available, required } = pendingTail;
        const issue: StreamDiagnostic = {
            severity: 'error', file: filePath, byteOffset: next.offset,
            message: `Incomplete SDS ${kind} (${available} of ${required} bytes available).`,
            guidance: 'Check the data transfer or recapture the recording.',
        };
        if (kind === 'payload') {
            const tick = Buffer.alloc(4);
            if (fs.readSync(fd, tick, 0, tick.length, next.offset) === tick.length) { issue.timeslot = tick.readUInt32LE(); }
        }
        return { records, issue };
    } finally { fs.closeSync(fd); }
}

async function openStaticSource(options: SdsFileSourceOptions, filePath: string, context: SourceContext) {
    const { streamName, metadir } = options;
    const checkRecording = staticFileGuard(filePath);
    const checkMetadata = (() => {
        if (options.format !== 'static-numeric' && options.format !== 'static-metadata') { return () => {}; }
        requireMetadataPath(options.metadataPath);
        try { return staticFileGuard(options.metadataPath); } catch (error) {
            throw Object.assign(new Error(`Cannot load SDS metadata ${options.metadataPath}: ${error instanceof Error ? error.message : String(error)}`),
                { diagnosticFile: options.metadataPath });
        }
    })();
    const checkStatic = (fd?: number) => { checkRecording(fd); checkMetadata(); };
    const { records, issue } = options.preview ? previewIndex(filePath) :
        { records: indexSdsRecords(filePath, { maxRecords: maxStaticRecords }), issue: undefined };
    const layout = options.format === 'static-numeric' || options.format === 'static-metadata' ? loadLayout(options.metadataPath, filePath) : undefined;
    if ((layout?.audio || layout?.raster) && options.format !== 'static-metadata') { fail('Expected a numeric SDS layout.', 'unsupportedFormat'); }
    const invalid = validateRecords(filePath, records, layout);
    if (invalid && !options.preview) { throw new Error(invalid.message); }
    const prefix = invalid ? records.slice(0, invalid.index) : records;
    const diagnostic: StreamDiagnostic | undefined = invalid ? {
        severity: 'error', file: filePath, message: invalid.message, byteOffset: invalid.byteOffset, timeslot: invalid.timeslot,
        guidance: invalid.guidance,
    } : issue;
    const prompts = await loadSpeech(filePath, metadir, prefix, layout, context.signal);
    context.signal.throwIfAborted();
    checkStatic();
    return createReader(filePath, streamName, prefix, layout, undefined, checkStatic, prompts, diagnostic);
}

/** A static reader must never combine its retained index/layout with changed input bytes. */
function staticFileGuard(filePath: string): (fd?: number) => void {
    const initial = fs.statSync(filePath, { bigint: true });
    if (!initial.isFile()) { fail(`${filePath}: expected a regular SDS input file.`, 'readFailed'); }
    const same = (current: fs.BigIntStats) => current.dev === initial.dev && current.ino === initial.ino &&
        current.birthtimeNs === initial.birthtimeNs && current.size === initial.size &&
        current.mtimeNs === initial.mtimeNs && current.ctimeNs === initial.ctimeNs;
    let failure: string | undefined;
    return (fd?: number) => {
        if (!failure) {
            try {
                if (!same(fs.statSync(filePath, { bigint: true })) ||
                    (fd !== undefined && !same(fs.fstatSync(fd, { bigint: true })))) {
                    failure = `${filePath}: static SDS input changed. Reopen the SDS Data View. Use live mode if recording is still in progress.`;
                }
            } catch (error) {
                failure = `${filePath}: static SDS input is unavailable: ${error instanceof Error ? error.message : String(error)}. Reopen the recording.`;
            }
        }
        if (failure) { fail(failure, 'readFailed'); }
    };
}

function recordTiming(records: ReturnType<typeof indexSdsRecords>, layout?: ReturnType<typeof loadLayout>) {
    const tickFrequency = layout?.tickFrequency ?? 1000;
    const timeOf = (i: number) => records[i].timestamp / tickFrequency;
    const frameCount = (i: number) => layout
        ? (records[i].dataSize ? (records[i].dataSize - layout.header.bytes) / layout.content.bytes : 0)
        : Number(records[i].dataSize > 0);
    // PCM samples can be much closer together than the SDS block timestamp ticks.
    // Keep their fractional times so fine waveform rasters do not merge samples.
    const frameTime = (i: number, frame: number): number => layout?.audio ? timeOf(i) + frame / layout.sampleFrequency :
        layout?.raster?.fps ? timeOf(i) + frame / layout.raster.fps :
            frame === 0 || !layout ? timeOf(i) :
                sdsFrameTimestamp(records[i].timestamp, tickFrequency, frame / layout.sampleFrequency) / tickFrequency;
    const blockEnd = (i: number): number => {
        const count = frameCount(i);
        if (layout?.audio) {
            // Use the same timestamp on both sides of a contiguous PCM boundary.
            // Adding a duration in seconds can otherwise create a one-pixel gap.
            const next = records[i + 1];
            if (next && count * tickFrequency === (next.timestamp - records[i].timestamp) * layout.sampleFrequency) {
                return timeOf(i + 1);
            }
            return frameTime(i, count);
        }
        if (layout?.raster?.fps) { return frameTime(i, count); }
        if (layout?.raster && count) {
            return i + 1 < records.length ? timeOf(i + 1) : timeOf(i) + 1 / layout.sampleFrequency;
        }
        return frameTime(i, Math.max(0, count - 1));
    };
    return { tickFrequency, timeOf, frameCount, frameTime, blockEnd };
}

function validateRecords(filePath: string, records: ReturnType<typeof indexSdsRecords>, layout?: ReturnType<typeof loadLayout>, start = 0) {
    const { tickFrequency, timeOf, frameCount, blockEnd } = recordTiming(records, layout);
    const invalid = (index: number, reason: string, guidance = 'Check the tick and sample rates and the block order at the producer.') => ({
        guidance,
        index, byteOffset: records[index].dataOffset - 8, timeslot: records[index].timestamp,
        message: `${filePath}, block at byte ${records[index].dataOffset - 8}: ${reason}`,
    });
    for (let i = start; i < records.length; ++i) {
        const { timestamp, dataSize } = records[i];
        if (i > 0 && timestamp < records[i - 1].timestamp) {
            return invalid(i, 'SDS time decreases; clock wrap is not supported');
        }
        if (!layout) { continue; }
        const limit = layout.raster ? maxRasterBytes : maxBlockBytes;
        if (dataSize > limit) { return invalid(i, `block exceeds the ${limit / 1024} KiB read limit`); }
        if (dataSize && (!Number.isInteger(frameCount(i)) || frameCount(i) < 0 ||
            (layout.raster && !layout.raster.fps && frameCount(i) !== 1))) {
            return invalid(i, 'payload does not match the fixed header/content layout', layout.audio || layout.raster ?
                'Check the producer format, dimensions, channels, bit depth, stride and plane layout.' :
                'Check header and content types against the producer layout.');
        }
        const last = blockEnd(i);
        const next = records[i + 1];
        const continuousRate = layout.raster?.fps ?? (layout.audio ? layout.sampleFrequency : undefined);
        const overlaps = next && next.timestamp >= timestamp && (continuousRate
            ? frameCount(i) * tickFrequency > (next.timestamp - timestamp) * continuousRate
            : last > timeOf(i + 1));
        if (!Number.isFinite(last) || overlaps || (layout.raster?.fps && dataSize &&
            last <= timeOf(i) + (frameCount(i) - 1) / layout.raster.fps)) {
            return invalid(i, 'content timing is out of range or overlaps the next block');
        }
    }
}

async function loadSpeech(filePath: string, metadir: string | undefined, records: ReturnType<typeof indexSdsRecords>,
    layout: ReturnType<typeof loadLayout> | undefined, signal: AbortSignal, bytes?: Buffer): Promise<SpeechPrompt[]> {
    signal.throwIfAborted();
    // This source's 32-bit audio is IEEE float; upstream prompt fixtures are integer PCM WAV.
    if (!metadir || !layout?.audio || layout.audio.bitDepth === 32 || !records.length) { return []; }
    const { timeOf, blockEnd, frameCount } = recordTiming(records, layout);
    return readSpeechPrompts({ recordingPath: filePath, metadir, ...layout.audio,
        recordBytes: layout.content.bytes, start: timeOf(0),
        blocks: records.map((record, i) => ({ time: timeOf(i), end: blockEnd(i), count: frameCount(i), dataOffset: record.dataOffset })),
        ...(bytes ? { readBytes: (offset: number, size: number) => bytes.subarray(offset, offset + size) } : {}),
    }, signal);
}

function createReader(filePath: string, streamName: string | undefined, records: ReturnType<typeof indexSdsRecords>, layout?: ReturnType<typeof loadLayout>, bytes?: Buffer, checkStatic: (fd?: number) => void = () => {}, prompts: SpeechPrompt[] = [], issue?: StreamDiagnostic) {
    const sourceId = createHash('sha256').update(process.platform === 'win32' ? filePath.toLowerCase() : filePath).digest('hex');
    const title = path.basename(filePath);
    const label = streamName ?? layout?.name ?? title;
    const { tickFrequency, timeOf, frameCount, frameTime, blockEnd } = recordTiming(records, layout);
    const audio = layout?.audio;
    const image = layout?.raster;
    const imageBlocks: number[] = [];
    if (image) {
        for (let i = 0; i < records.length; ++i) {
            if (frameCount(i)) { imageBlocks.push(i); }
        }
    }
    const lastBlock = records.length - 1;
    const range = lastBlock >= 0 ? { start: timeOf(0), end: blockEnd(lastBlock) } : null;
    const fields: Field[] = audio ? Array.from({ length: audio.channels }, (_, channel) => ({
        name: `Channel ${channel + 1}`, signalId: `audio:${channel}`, unit: undefined, section: 'content',
        byteOffset: channel * audio.bitDepth / 8,
    })) : layout ? (['header', 'content'] as const).flatMap(section =>
        layout[section].fields.map(({ descriptor, byteOffset }) => ({
            name: descriptor.value, unit: descriptor.unit, signalId: `${section}:${descriptor.value}`, section, descriptor, byteOffset,
        }))) : [{ name: 'data_size', unit: 'bytes', signalId: 'data_size', section: 'content', byteOffset: 0 }];
    const plottableFields = fields.filter(field => !field.descriptor?.dimensions);
    const signals: Array<{ id: string; streamId: string; label: string; fieldName: string; unit: string | undefined; graphType: number;
        rangeScopeIds: number[]; infoOnly?: boolean; analysis?: { kind: 'scalar' | 'luma'; sampleRate?: number } }> = plottableFields.map(({ name, unit, signalId, section }) => ({
            id: signalId, streamId, label: name, fieldName: name, unit, graphType: 1, rangeScopeIds: [rangeScopeId],
            analysis: { kind: 'scalar', ...(layout && section === 'content' ? { sampleRate: layout.sampleFrequency } : {}) },
        }));
    if (image) {
        signals.push({ id: imageSignalId, streamId, label, fieldName: imageSignalId, unit: undefined, graphType: 4, rangeScopeIds: [rangeScopeId],
            analysis: { kind: 'luma', ...(image.fps ? { sampleRate: image.fps } : {}) } });
    }
    if (prompts.length) {
        signals.push({ id: speechSignalId, streamId, label: 'Spoken words', fieldName: speechSignalId,
            unit: undefined, graphType: 3, rangeScopeIds: [rangeScopeId], infoOnly: true });
    }
    const fieldsBySignal = new Map(plottableFields.map(field => [field.signalId, field]));
    const headerDescriptors = layout?.header.fields.map(({ descriptor }) => descriptor) ?? [];
    const contentDescriptors = layout?.content.fields.map(({ descriptor }) => descriptor) ?? [];
    let fd = layout && !bytes ? fs.openSync(filePath, 'r') : undefined;
    let closed = false;
    const verify = () => checkStatic(fd);
    try { verify(); } catch (error) {
        if (fd !== undefined) { fs.closeSync(fd); }
        throw error;
    }

    function requireField(id: unknown): Field {
        const field = typeof id === 'string' ? fieldsBySignal.get(id) : undefined;
        if (!field) { fail('Unknown SDS signal.', 'unknownTarget'); }
        return field;
    }

    function payload(i: number, offset = 0, dataSize = records[i].dataSize): Buffer {
        const dataOffset = records[i].dataOffset + offset;
        if (bytes) { return bytes.subarray(dataOffset, dataOffset + dataSize); }
        if (closed) { fail('SDS payload reader is closed.', 'readFailed'); }
        if (fd === undefined) { verify(); fd = fs.openSync(filePath, 'r'); }
        verify();
        const data = Buffer.alloc(dataSize);
        let length = 0;
        while (length < dataSize) {
            let read: number;
            try {
                read = fs.readSync(fd, data, length, dataSize - length, dataOffset + length);
            } catch (error) {
                fail(`${filePath}: cannot read payload at byte ${dataOffset}: ${error instanceof Error ? error.message : String(error)}`, 'readFailed');
            }
            if (!read) { fail(`${filePath}: incomplete payload at byte ${dataOffset}`, 'readFailed'); }
            length += read;
        }
        verify();
        return data;
    }

    function decode(i: number, data: Buffer, descriptors: NonNullable<Field['descriptor']>[], offset: number) {
        const { timestamp, dataSize } = records[i];
        const { values } = decodeRecordFrame({ timestamp, dataSize, data }, descriptors, tickFrequency, 0, offset, 0);
        for (const descriptor of descriptors) {
            if (!Number.isFinite(values[descriptor.value])) {
                fail(`${filePath}: non-finite ${descriptor.value} at byte ${records[i].dataOffset + offset}`, 'readFailed');
            }
        }
        return values;
    }

    function displayClass(value: number, labels: ReadonlyMap<string, string>) {
        return `${value} (${labels.get(String(value)) ?? '?'})`;
    }

    function inspectFields(i: number, data: Buffer, descriptors: NonNullable<Field['descriptor']>[], offset: number) {
        return Object.fromEntries(descriptors.map(descriptor => {
            const dimensions = descriptor.dimensions;
            const width = sdsDataTypeSize(descriptor.type!);
            const values = Array.from({ length: dimensions?.count ?? 1 }, (_, element) => {
                const value = decode(i, data, [descriptor], offset + element * width)[descriptor.value];
                return descriptor.classLabels ? displayClass(value, descriptor.classLabels) : value;
            });
            offset += values.length * width;
            return [descriptor.value, !dimensions ? values[0] : dimensions.y === 1 ? values :
                Array.from({ length: dimensions.y }, (_, row) => values.slice(row * dimensions.x, (row + 1) * dimensions.x))];
        }));
    }

    function observationCount(i: number, field: Field): number {
        return field.section === 'header' ? Number(records[i].dataSize > 0) : frameCount(i);
    }

    function floatSample(i: number, data: Buffer, offset: number): number {
        const value = data.readFloatLE(offset);
        if (!Number.isFinite(value)) {
            fail(`${filePath}: non-finite PCM sample at byte ${records[i].dataOffset + offset}`, 'readFailed');
        }
        return value;
    }

    function valueAt(i: number, frame: number, field: Field, data?: Buffer): number {
        if (audio && layout) {
            const bytes = data ?? payload(i);
            const offset = frame * layout.content.bytes + field.byteOffset;
            if (audio.bitDepth === 32) { return floatSample(i, bytes, offset); }
            const width = audio.bitDepth / 8;
            const half = 2 ** (audio.bitDepth - 1);
            return (width === 1 ? bytes.readUInt8(offset) - half : bytes.readIntLE(offset, width)) / half;
        }
        if (!field.descriptor || !layout) { return records[i].dataSize; }
        const offset = field.byteOffset + (field.section === 'content' ? layout.header.bytes + frame * layout.content.bytes : 0);
        return decode(i, data ?? payload(i), [field.descriptor], offset)[field.name];
    }

    // Index only on the first miss. Long runs of empty blocks must not make pointer moves linear.
    const previousSamples = new Map<string, Int32Array>();
    function observationBlock(index: number, field: Field) {
        if (index < 0 || observationCount(index, field) || audio) { return index; }
        let previous = previousSamples.get(field.section);
        if (!previous) {
            previous = new Int32Array(records.length);
            for (let i = 0, last = -1; i < records.length; i++) {
                if (observationCount(i, field)) { last = i; }
                previous[i] = last;
            }
            previousSamples.set(field.section, previous);
        }
        return previous[index];
    }

    function frameBoundary(i: number, field: Field, time: number, inclusive = false): number {
        let lo = 0;
        let hi = observationCount(i, field);
        while (lo < hi) {
            const mid = lo + Math.floor((hi - lo) / 2);
            const at = frameTime(i, mid);
            if (at < time || (inclusive && at === time)) { lo = mid + 1; } else { hi = mid; }
        }
        return lo;
    }

    function boundary(time: number, inclusive = false, blocks?: readonly number[]): number {
        let lo = 0;
        let hi = blocks?.length ?? records.length;
        while (lo < hi) {
            const mid = lo + Math.floor((hi - lo) / 2);
            const at = timeOf(blocks ? blocks[mid] : mid);
            if (at < time || (inclusive && at === time)) { lo = mid + 1; } else { hi = mid; }
        }
        return lo;
    }

    function imageFrame(i: number, time: number, inclusive: boolean) {
        if (!image || i < 0) { return undefined; }
        let lo = 0;
        let hi = frameCount(i);
        while (lo < hi) {
            const mid = lo + Math.floor((hi - lo) / 2);
            const at = frameTime(i, mid);
            if (at < time || (inclusive && at === time)) { lo = mid + 1; } else { hi = mid; }
        }
        const frame = lo - 1;
        if (frame < 0) { return undefined; }
        return { i, frame, time: frameTime(i, frame), end: lo < frameCount(i) ? frameTime(i, lo) : blockEnd(i) };
    }

    function imageAt(time: number, limits?: unknown) {
        if (!image) { return null; }
        const size = previewSize(image, limits);
        const frame = imageFrame(boundary(time, true) - 1, time, true);
        if (!frame || time >= frame.end) { return null; }
        return { ...size, time: frame.time, src: rasterPng(image, payload(frame.i, frame.frame * image.frameBytes, image.frameBytes), size.width, size.height) };
    }

    async function filmstrip(trace: { height?: number }, raster: Raster, abort: AbortSignal) {
        if (!image) { fail('Unknown SDS image signal.', 'unknownTarget'); }
        const { t0, dt, width } = raster;
        const size = previewSize(image, { width: image.width, height: trace.height });
        const items: { x: number; width: number; height: number; time: number; src: string }[] = [];
        let decodedPixels = 0;
        let encodedBytes = 0;
        const lastFrameInColumn = (x: number) => {
            const limit = t0 + (x + 1) * dt;
            const i = imageBlocks[boundary(limit, false, imageBlocks) - 1];
            const frame = imageFrame(i ?? -1, limit, false);
            return frame && frame.end > t0 + x * dt ? frame : undefined;
        };
        for (let x = 0; x < width;) {
            abort.throwIfAborted();
            const frame = lastFrameInColumn(x);
            if (!frame) { x++; continue; }
            const start = Math.min(x, Math.floor((frame.time - t0) / dt));
            const clip = Math.min(width, start + size.width, Math.ceil((frame.end - t0) / dt));
            if (clip <= x) { x++; continue; }
            let end = x + 1;
            while (end < clip) {
                const next = lastFrameInColumn(end);
                if (next?.i !== frame.i || next.frame !== frame.frame) { break; }
                ++end;
            }
            decodedPixels += image.width * image.height;
            if (decodedPixels > 8 * 1024 * 1024) { fail('SDS filmstrip exceeds the decode budget; zoom in or reduce the viewport width.', 'unsupportedFormat'); }
            const src = rasterPng(image, payload(frame.i, frame.frame * image.frameBytes, image.frameBytes), size.width, size.height, x - start, end - x);
            encodedBytes += src.length;
            if (encodedBytes > 8 * 1024 * 1024) { fail('SDS filmstrip exceeds the encoded response budget.', 'unsupportedFormat'); }
            items.push({ x, width: end - x, height: size.height, time: frame.time, src });
            x = end;
            await yieldTurn(undefined, { signal: abort });
        }
        verify();
        return { items };
    }

    async function nativeSamples(params: { signalId?: unknown; start?: unknown; end?: unknown; limit?: unknown; last?: unknown },
        { signal: abort }: Context, complete = false) {
        verify();
        abort.throwIfAborted();
        const luma = image && params.signalId === imageSignalId ? image : undefined;
        const field: Field = luma ? { name: label, signalId: imageSignalId, section: 'content', unit: undefined, byteOffset: 0 } : requireField(params.signalId);
        const start = params.start === undefined ? -Infinity : requireTime(params.start);
        const end = params.end === undefined ? Infinity : requireTime(params.end);
        if (end < start || (params.last !== undefined && typeof params.last !== 'boolean')) { fail('Expected ordered sample bounds and an optional boolean last flag.', 'invalidRequest'); }
        const limit = complete ? maxViewportObservations : params.limit;
        if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > maxViewportObservations) {
            fail('Expected an analysis sample limit between 1 and 262144.', 'invalidRequest');
        }
        const rows: Array<{ time: number; value: number }> = [];
        const first = Math.max(0, boundary(start) - 1);
        const stop = boundary(end);
        let payloadBytes = 0;
        let decodedPixels = 0;
        let framesUntilYield = 1024;
        for (let i = params.last ? stop - 1 : first; params.last ? i >= first : i < stop; params.last ? i-- : i++) {
            if (i % 8192 === 0) { await yieldTurn(undefined, { signal: abort }); }
            const from = frameBoundary(i, field, start);
            const to = frameBoundary(i, field, end);
            if (from >= to) { continue; }
            if (complete && rows.length + to - from > limit) { fail('SDS statistics exceed the 262144-observation limit; narrow the interval.', 'unsupportedFormat'); }
            if (layout) {
                payloadBytes += records[i].dataSize;
                if (payloadBytes > maxViewportPayloadBytes) { fail('SDS analysis exceeds the 8 MiB input payload limit; narrow the interval.', 'unsupportedFormat'); }
            }
            const data = layout ? payload(i) : undefined;
            for (let frame = params.last ? to - 1 : from; params.last ? frame >= from : frame < to; params.last ? frame-- : frame++) {
                if (--framesUntilYield === 0) { await yieldTurn(undefined, { signal: abort }); framesUntilYield = 1024; }
                abort.throwIfAborted();
                if (luma) {
                    decodedPixels += luma.width * luma.height;
                    if (decodedPixels > 8 * 1024 * 1024) { fail('SDS image analysis exceeds the 8388608-pixel decode limit; narrow the interval.', 'unsupportedFormat'); }
                }
                rows.push({ time: frameTime(i, frame), value: luma ? rasterLuma(luma,
                    data!.subarray(frame * luma.frameBytes, (frame + 1) * luma.frameBytes)) : valueAt(i, frame, field, data) });
                if (!complete && rows.length === limit) { verify(); return params.last ? rows.reverse() : rows; }
            }
        }
        verify();
        abort.throwIfAborted();
        return params.last ? rows.reverse() : rows;
    }

    return {
        // Internal, zero-copy clock for exact recording-set comparisons.
        blockClock: () => ({ records, tickFrequency }),
        catalogue() {
            verify();
            const axes = ['x', 'y', 'z'].map(name => fields.find(field => field.name.toLowerCase() === name && !field.descriptor?.dimensions));
            const vector3D = !audio && !image && axes.every(field => field && field.unit === axes[0]?.unit) &&
                ['rad/s', 'deg/s'].includes(axes[0]?.unit ?? '') ?
                { inputs: axes.map(field => field!.signalId), label: '3D angular velocity' } : undefined;
            return {
                sourceId, title, unit: 's', origin: 0, range,
                ...(issue && { diagnostics: [issue] }),
                capabilities: audio || image ? ['navigate', 'media', 'inspectPaging', 'statistics', 'timeSlot', 'transition'] : ['navigate', 'inspectPaging', 'statistics', 'timeSlot', 'transition'],
                signals,
                streams: [{
                    id: streamId, label, tickFrequency, ...(layout?.classes.length ? { classes: layout.classes } : {}),
                    description: layout?.description, kind: audio ? 'audio' : image ? 'image' : 'values', ...range, blockCount: issue ? undefined : records.length,
                    ...(issue && { diagnostics: [issue] }),
                    ...(issue && !records.length && { status: 'error', error: issue.message }),
                    ...(vector3D ? { vector3D } : {}),
                    ...(audio ? { audio } : {}),
                    ...(image ? { image: { pixelFormat: image.pixelFormat, width: image.width, height: image.height } } : {}),
                    fields: fields.map(({ name, unit, signalId, section, descriptor }) => ({ name, label: name, unit, section,
                        ...(descriptor?.dimensions ? {} : { signalId }) })),
                }],
                tree: [{ id: streamId, kind: 'group', label, children: signals.filter(signal => !signal.infoOnly).map(signal => ({ ...signal, kind: 'signal' })) }],
                rangeScopes: [{ id: rangeScopeId, scope: 'stream', streamId, blockTimeSlots: true }],
            };
        },
        fit({ streamIds }: { streamIds?: unknown }) {
            verify();
            return requireSelection(streamIds) ? range : null;
        },
        async transition(params: { signalId?: unknown; time?: unknown; mode?: unknown }, { signal: abort }: Context) {
            verify();
            const field = requireField(params.signalId), time = requireTime(params.time);
            if (!['snap', 'previous', 'next'].includes(String(params.mode))) { fail('Invalid transition mode.', 'invalidRequest'); }
            let previous: number | undefined, left: number | undefined, right: number | undefined;
            let visited = 0;
            outer: for (let i = 0; i < records.length; i++) {
                if (i % 256 === 0) { await yieldTurn(undefined, { signal: abort }); verify(); }
                const data = layout ? payload(i) : undefined;
                for (let frame = 0; frame < observationCount(i, field); frame++) {
                    if (++visited % 8192 === 0) { await yieldTurn(undefined, { signal: abort }); verify(); }
                    const value = valueAt(i, frame, field, data), at = frameTime(i, frame);
                    const changed = previous === undefined || previous !== value;
                    previous = value;
                    if (!changed) { continue; }
                    if (at === time && params.mode === 'snap') { return { time }; }
                    if (at < time) { left = at; }
                    if (at > time) { right = at; break outer; }
                }
            }
            verify(); abort.throwIfAborted();
            const target = params.mode === 'previous' ? left : params.mode === 'next' ? right :
                left === undefined ? right : right === undefined || time - left <= right - time ? left : right;
            return target === undefined ? null : { time: target };
        },
        timeSlot(params: { scopeId?: unknown; time?: unknown; mode?: unknown; start?: unknown; end?: unknown }) {
            verify();
            if (params.scopeId !== rangeScopeId) { fail('Unknown SDS range scope.', 'unknownTarget'); }
            const time = requireTime(params.time);
            if (!['at', 'previous', 'next'].includes(String(params.mode))) { fail('Invalid time-slot mode.', 'invalidRequest'); }
            const after = boundary(time, true);
            let index = -1;
            if (params.mode === 'previous') { index = boundary(time) - 1; } else if (params.mode === 'next') {
                if (after < records.length) { index = boundary(timeOf(after), true) - 1; }
            } else {
                const left = after - 1;
                if (left >= 0 && (timeOf(left) === time || time < blockEnd(left))) { index = left; } else if (params.start !== undefined || params.end !== undefined) {
                    const start = requireTime(params.start), end = requireTime(params.end);
                    if (!(start <= time && time < end)) { fail('Invalid time-slot pixel bounds.', 'invalidRequest'); }
                    if (left >= 0 && (blockEnd(left) > start || timeOf(left) >= start)) { index = left; }
                    if (after < records.length && timeOf(after) < end &&
                        (index < 0 || timeOf(after) - time < time - blockEnd(left))) {
                        index = boundary(timeOf(after), true) - 1;
                    }
                }
            }
            return index < 0 ? null : { time: timeOf(index), end: blockEnd(index) };
        },
        cursor(params: { time?: unknown; signalId?: unknown }) {
            verify();
            const time = requireTime(params.time);
            if ((image && params.signalId === imageSignalId) || (prompts.length && params.signalId === speechSignalId)) { return null; }
            const field = requireField(params.signalId);
            const i = observationBlock(boundary(time, true) - 1, field);
            if (i < 0) { return null; }
            if (audio && time >= blockEnd(i)) { return null; }
            const frame = frameBoundary(i, field, time, true) - 1;
            if (frame < 0) { return null; }
            const value = valueAt(i, frame, field);
            const labels = field.descriptor?.classLabels;
            return { signalId: field.signalId, time: frameTime(i, frame), value, timeslot: records[i].timestamp,
                ...(labels ? { display: displayClass(value, labels) } : {}) };
        },
        inspect(params: { time?: unknown; streamId?: unknown; includeImage?: boolean; previewSize?: unknown; recordOffset?: unknown; recordLimit?: unknown }) {
            verify();
            if (params.streamId !== streamId) { fail('Unknown SDS stream.', 'unknownTarget'); }
            const time = requireTime(params.time);
            const paged = params.recordOffset !== undefined || params.recordLimit !== undefined;
            if (paged && (typeof params.recordOffset !== 'number' || !Number.isSafeInteger(params.recordOffset) || params.recordOffset < 0 ||
                typeof params.recordLimit !== 'number' || !Number.isSafeInteger(params.recordLimit) || params.recordLimit < 1 || params.recordLimit > 128)) {
                fail('Expected recordOffset >= 0 and recordLimit between 1 and 128, both safe integers.', 'invalidRequest');
            }
            const i = boundary(time, true) - 1;
            if (i < 0) { return null; }
            const { timestamp, dataSize, dataOffset } = records[i];
            const recordCount = audio || image || !dataSize ? 0 : frameCount(i);
            const recordOffset = paged ? params.recordOffset as number : 0;
            if (recordOffset > recordCount) { fail('recordOffset exceeds the inspected record count.', 'invalidRequest'); }
            const count = paged ? Math.min(params.recordLimit as number, recordCount - recordOffset) : recordCount;
            const block = { streamId, time: timeOf(i), timeslot: timestamp, size: dataSize, blockNumber: i + 1, ...(issue ? {} : { blockCount: records.length }), byteOffset: dataOffset - 8,
                ...(paged ? { recordOffset, recordCount } : {}) };
            if (image) {
                const preview = params.includeImage === false ? null : imageAt(time, params.previewSize);
                return { ...block, end: blockEnd(i), header: {}, records: [], ...(preview ? { image: preview } : {}) };
            }
            if (!dataSize) { return { ...block, header: {}, records: [] }; }
            if (audio) { return { ...block, end: blockEnd(i), header: {}, records: [] }; }
            if (!layout) { return { ...block, header: {}, records: count ? [{ data_size: dataSize }] : [] }; }
            const elements = (descriptors: typeof headerDescriptors) => descriptors.reduce((sum, descriptor) => sum + (descriptor.dimensions?.count ?? 1), 0);
            if (elements(headerDescriptors) + count * elements(contentDescriptors) > maxInspectionValues) {
                fail(`${filePath}, block at byte ${records[i].dataOffset - 8}: inspection exceeds ${maxInspectionValues} values`, 'unsupportedFormat');
            }
            const data = payload(i);
            return {
                ...block, header: inspectFields(i, data, headerDescriptors, 0),
                records: Array.from({ length: count }, (_, frame) => inspectFields(i, data, contentDescriptors, layout.header.bytes + (recordOffset + frame) * layout.content.bytes)),
            };
        },
        async media(params: { action?: unknown; time?: unknown; end?: unknown; streamId?: unknown }, { signal: abort }: Context) {
            verify();
            if (params.streamId !== streamId) { fail('Unknown SDS stream.', 'unknownTarget'); }
            if (params.action === 'image' && image) {
                abort.throwIfAborted();
                return imageAt(requireTime(params.time));
            }
            if (params.action !== 'audio' || !audio || !layout) { fail('Unsupported SDS media action.', 'unsupportedFormat'); }
            const requestedStart = requireTime(params.time);
            const requestedEnd = params.end === undefined ? Math.max(requestedStart, range?.end ?? requestedStart) : requireTime(params.end);
            if (requestedEnd < requestedStart) { fail('Expected ordered audio bounds.', 'invalidRequest'); }
            if (!range) { return null; }
            const start = Math.max(requestedStart, range.start);
            const end = Math.min(requestedEnd, range.end);
            if (end <= start) { return null; }
            const align = layout.content.bytes;
            const rate = audio.sampleRate;
            const frameOffset = (time: number) => {
                const offset = (time - start) * rate;
                const nearest = Math.round(offset);
                // Avoid adding a frame when subtraction of two rounded timestamps lands just above an integer.
                const tolerance = Math.min(0.25, Number.EPSILON * Math.max(Math.abs(time), Math.abs(start)) * rate);
                return Math.abs(offset - nearest) <= tolerance ? nearest : Math.ceil(offset);
            };
            const frames = Math.max(1, frameOffset(end));
            const size = frames * align;
            if (size > maxAudioBytes) { fail('PCM response exceeds the 1 MiB payload limit.', 'unsupportedFormat'); }
            const float = audio.bitDepth === 32;
            const dataChunk = float ? 50 : 36;
            const dataOffset = dataChunk + 8;
            const wave = Buffer.alloc(dataOffset + size + (size % 2));
            wave.write('RIFF', 0);
            wave.writeUInt32LE(wave.length - 8, 4);
            wave.write('WAVEfmt ', 8);
            wave.writeUInt32LE(float ? 18 : 16, 16);
            wave.writeUInt16LE(float ? 3 : 1, 20);
            wave.writeUInt16LE(audio.channels, 22);
            wave.writeUInt32LE(rate, 24);
            wave.writeUInt32LE(rate * align, 28);
            wave.writeUInt16LE(align, 32);
            wave.writeUInt16LE(audio.bitDepth, 34);
            if (float) {
                wave.write('fact', 38);
                wave.writeUInt32LE(4, 42);
                wave.writeUInt32LE(frames, 46);
            }
            wave.write('data', dataChunk);
            wave.writeUInt32LE(size, dataChunk + 4);
            const output = wave.subarray(dataOffset, dataOffset + size);
            if (audio.bitDepth === 8) { output.fill(0x80); }
            const first = Math.max(0, boundary(start) - 1);
            for (let i = first; i < records.length && timeOf(i) < end; ++i) {
                if ((i - first) % 256 === 0) { await yieldTurn(undefined, { signal: abort }); }
                const count = frameCount(i);
                if (!count) { continue; }
                const blockStart = timeOf(i);
                const blockFrame = frameOffset(blockStart);
                const from = Math.max(0, blockFrame);
                const to = Math.min(frames, blockFrame + count);
                if (to <= from) { continue; }
                const data = payload(i);
                const firstByte = (from - blockFrame) * align;
                const lastByte = (to - blockFrame) * align;
                if (float) {
                    for (let offset = firstByte; offset < lastByte; offset += 4) { floatSample(i, data, offset); }
                }
                data.copy(output, from * align, firstByte, lastByte);
            }
            abort.throwIfAborted();
            verify();
            return { src: `data:audio/wav;base64,${wave.toString('base64')}`, start, end };
        },
        readAnalysisSamples: (params: Parameters<typeof nativeSamples>[0], context: Context) => nativeSamples(params, context),
        async statistics(params: { signalId?: unknown; start?: unknown; end?: unknown }, context: Context) {
            const rows = await nativeSamples(params, context, true);
            if (!rows.length) { return null; }
            let min = Infinity;
            let max = -Infinity;
            let mean = 0;
            for (let i = 0; i < rows.length; i++) {
                const value = rows[i].value;
                min = Math.min(min, value);
                max = Math.max(max, value);
                // Weighted averaging avoids overflowing the sum for finite high-magnitude observations.
                mean = mean * (i / (i + 1)) + value / (i + 1);
            }
            return { count: rows.length, min, max, mean };
        },
        async exportCapture(params: { streamIds?: unknown; measurementsOnly?: unknown } = {}, { signal: abort }: Context) {
            verify();
            abort.throwIfAborted();
            if (issue) { fail(issue.message, 'readFailed'); }
            if (params.measurementsOnly !== undefined && params.measurementsOnly !== false) { fail('Measurement-only exports are not supported.', 'unsupportedFormat'); }
            // Signal assignment controls graph/query targets; retained streams expose all record fields.
            // GUI signal selection and viewport bounds never narrow a full-recording capture.
            const included = requireSelection(params.streamIds);
            const catalogue = this.catalogue();
            const capture = { sdsProfile: 'local-v1', label: title, unit: 's', start: included ? range?.start ?? 0 : 0, end: included ? range?.end ?? 0 : 0,
                catalogue: included ? catalogue : { ...catalogue, range: null, signals: [], streams: [], tree: [], rangeScopes: [] },
                streams: [] as Array<Record<string, unknown>>, tags: [] };
            if (!included) { return capture; }
            const sourceBytes = records.reduce((total, record) => total + 8 + record.dataSize, 0);
            if (sourceBytes > 4 * 1024 * 1024) { fail('SDS capture exceeds the 4 MiB source limit.', 'unsupportedFormat'); }
            let observations = prompts.length;
            let encodedBytes = Buffer.byteLength(JSON.stringify(capture));
            const charge = (value: unknown) => {
                encodedBytes += Buffer.byteLength(JSON.stringify(value));
                if (encodedBytes > 8 * 1024 * 1024) { fail('SDS capture exceeds the 8 MiB JSON limit.', 'unsupportedFormat'); }
            };
            const sampleSignals = plottableFields.map(field => ({ ...signals.find(signal => signal.id === field.signalId)!,
                samples: [] as Array<{ time: number; value: number; rawValue?: number; display?: string; blockIndex: number }> }));
            const blocks: Array<Record<string, unknown>> = [];
            let framesUntilYield = 1024;
            for (let i = 0; i < records.length; i++) {
                if (i % 256 === 0) { await yieldTurn(undefined, { signal: abort }); }
                abort.throwIfAborted();
                const count = fields.reduce((sum, field) => sum + observationCount(i, field) * (field.descriptor?.dimensions?.count ?? 1), 0);
                observations += count + (image ? frameCount(i) : 0);
                if (observations > 262144) { fail('SDS capture exceeds the 262144-observation limit.', 'unsupportedFormat'); }
                const data = payload(i);
                for (let f = 0; f < plottableFields.length; f++) {
                    const field = plottableFields[f];
                    for (let frame = 0; frame < observationCount(i, field); frame++) {
                        if (--framesUntilYield === 0) { await yieldTurn(undefined, { signal: abort }); framesUntilYield = 1024; }
                        const value = valueAt(i, frame, field, data);
                        const offset = field.byteOffset + (field.section === 'content' && layout ? layout.header.bytes + frame * layout.content.bytes : 0);
                        const rawValue = field.descriptor ? decode(i, data, [{ ...field.descriptor, scale: 1, offset: 0 }], offset)[field.name] : value;
                        const sample = { time: frameTime(i, frame), value, rawValue, blockIndex: i, timeslot: records[i].timestamp,
                            ...(field.descriptor?.classLabels ? { display: displayClass(value, field.descriptor.classLabels) } : {}) };
                        charge(sample);
                        sampleSignals[f].samples.push(sample);
                    }
                }
                const block: Record<string, unknown> = { time: timeOf(i), end: blockEnd(i), timeslot: records[i].timestamp, size: records[i].dataSize, byteOffset: records[i].dataOffset - 8 };
                if (audio && data.length) {
                    const media = await this.media({ streamId, action: 'audio', time: timeOf(i), end: blockEnd(i) }, { signal: abort });
                    if (!media) { fail('Required PCM block could not be captured.', 'readFailed'); }
                    block.audio = { ...media, framePeriod: 1 / audio.sampleRate };
                } else {
                    block.sdsPayloadBase64 = data.toString('base64');
                    if (image && data.length) {
                        const frames = [];
                        for (let frame = 0; frame < frameCount(i); frame++) {
                            abort.throwIfAborted();
                            frames.push({ time: frameTime(i, frame), end: frame + 1 < frameCount(i) ? frameTime(i, frame + 1) : blockEnd(i),
                                width: image.width, height: image.height,
                                luma: rasterLuma(image, data.subarray(frame * image.frameBytes, (frame + 1) * image.frameBytes)),
                                src: rasterPng(image, data.subarray(frame * image.frameBytes, (frame + 1) * image.frameBytes), image.width, image.height) });
                            await yieldTurn(undefined, { signal: abort });
                        }
                        block.frames = frames;
                        block.image = frames[0];
                    } else if (!image && !audio) {
                        block.header = data.length && layout ? inspectFields(i, data, headerDescriptors, 0) : {};
                        block.records = !data.length ? [] : !layout ? [{ data_size: data.length }] :
                            Array.from({ length: frameCount(i) }, (_, frame) => inspectFields(i, data, contentDescriptors, layout.header.bytes + frame * layout.content.bytes));
                    }
                }
                charge(block);
                blocks.push(block);
            }
            capture.streams.push({ id: streamId, label, kind: audio ? 'audio' : image ? 'image' : 'values',
                ...(layout ? { sdsMetadata: layout.metadataText } : {}), signals: [...sampleSignals, ...(prompts.length ? [{ ...signals.find(signal => signal.id === speechSignalId)!,
                    samples: prompts.map(prompt => ({ ...prompt, kind: 'interval' })) }] : [])], blocks,
                quality: records.flatMap((record, i) => record.dataSize === 0 && i + 1 < records.length
                    ? [{ time: timeOf(i), end: timeOf(i + 1), what: 1 }] : []) });
            verify();
            abort.throwIfAborted();
            if (Buffer.byteLength(JSON.stringify(capture)) > 8 * 1024 * 1024) { fail('SDS capture exceeds the 8 MiB JSON limit.', 'unsupportedFormat'); }
            return capture;
        },
        navigate(params: { time?: unknown; streamIds?: unknown; mode?: unknown }) {
            verify();
            const selected = requireSelection(params.streamIds);
            const time = requireTime(params.time);
            if (params.mode !== 'previous' && params.mode !== 'next') { fail('Expected previous or next.', 'invalidRequest'); }
            const i = params.mode === 'next' ? boundary(time, true) : boundary(time) - 1;
            return selected && i >= 0 && i < records.length ? { time: timeOf(i) } : null;
        },
        async viewport(trace: { signalId: string; height?: number }, raster: Raster, { signal: abort }: Context) {
            verify();
            if (prompts.length && trace.signalId === speechSignalId) {
                const columns = new Map<number, { x: number; x2: number; text: string }>();
                for (let i = 0; i < prompts.length; i++) {
                    if (i % 1024 === 0) { await yieldTurn(undefined, { signal: abort }); }
                    const prompt = prompts[i];
                    if (prompt.time >= raster.end) { break; }
                    if (prompt.end <= raster.start) { continue; }
                    const x = Math.max(0, Math.floor((prompt.time - raster.t0) / raster.dt));
                    const x2 = Math.min(raster.width, Math.ceil((prompt.end - raster.t0) / raster.dt));
                    if (x < raster.width && x2 > x) { columns.set(x, { x, x2, text: prompt.display }); }
                }
                verify(); abort.throwIfAborted();
                return { items: [...columns.values()] };
            }
            if (image && trace.signalId === imageSignalId) { return filmstrip(trace, raster, abort); }
            const field = requireField(trace.signalId);
            const { t0, dt, width } = raster;
            const points: Point[] = [];
            const first = boundary(t0);
            let i = Math.max(0, first - 1);
            let framesUntilYield = 1024;
            let observations = 0;
            let payloadBytes = 0;
            let continuesRight = false;
            const end = t0 + width * dt;
            for (; i < records.length && timeOf(i) < end; ++i) {
                if (i % 8192 === 0) { await yieldTurn(undefined, { signal: abort }); }
                const startFrame = frameBoundary(i, field, t0);
                const endFrame = frameBoundary(i, field, end);
                const count = observationCount(i, field);
                const carry = startFrame > 0 && (audio ? t0 < blockEnd(i) : (startFrame < count ||
                    (i + 1 < records.length && (timeOf(i + 1) > t0 || observationCount(i + 1, field) > 0))));
                const from = carry ? startFrame - 1 : startFrame;
                if (from < endFrame) {
                    observations += endFrame - from;
                    if (observations > maxViewportObservations) {
                        fail('SDS graph trace exceeds the 262144-observation limit; zoom in and retry.', 'unsupportedFormat');
                    }
                    if (layout) {
                        payloadBytes += records[i].dataSize;
                        if (payloadBytes > maxViewportPayloadBytes) {
                            fail('SDS graph trace exceeds the 8 MiB input payload limit; zoom in and retry.', 'unsupportedFormat');
                        }
                    }
                }
                abort.throwIfAborted();
                const data = layout && from < endFrame ? payload(i) : undefined;
                for (let frame = from; frame < endFrame; ++frame) {
                    if (--framesUntilYield === 0) {
                        await yieldTurn(undefined, { signal: abort });
                        framesUntilYield = 1024;
                    }
                    abort.throwIfAborted();
                    const value = valueAt(i, frame, field, data);
                    const x = frame < startFrame ? -1 : Math.min(width - 1, Math.floor((frameTime(i, frame) - t0) / dt));
                    const last = points[points.length - 1];
                    if (last?.x === x) {
                        last.min = Math.min(last.min, value);
                        last.max = Math.max(last.max, value);
                        last.next = value;
                    } else {
                        points.push({ x, min: value, max: value, next: value });
                    }
                }
                if (endFrame < count) { continuesRight = true; }
            }
            if (audio && i > 0 && blockEnd(i - 1) > end) {
                continuesRight = true;
            } else if (!audio && i > 0 && i < records.length && observationCount(i, field) && observationCount(i - 1, field)) {
                continuesRight = true;
            }
            verify();
            return { points, continuesRight: points.length > 0 && continuesRight };
        },
        async ranges(scope: number, raster: Raster, { signal: abort }: Context) {
            verify();
            if (scope !== rangeScopeId) { fail('Unknown SDS range scope.', 'unknownTarget'); }
            const { t0, dt, width, start, end, includeTimeSlots } = raster;
            const slots = new Map<string, { x1: number; x2: number; what: number }>();
            const gaps: { x1: number; x2: number; what: number }[] = [];
            const toX = (time: number) => Math.floor((time - t0) / dt);
            const first = boundary(start);
            let gapStart: number | undefined = first > 0 && (audio || image) ? Math.max(start, blockEnd(first - 1)) :
                first > 0 && !records[first - 1].dataSize ? start : undefined;
            function closeGap(time: number) {
                if (gapStart === undefined || time <= gapStart) { return; }
                const x1 = Math.max(0, toX(gapStart));
                const x2 = Math.min(width, Math.ceil((time - t0) / dt));
                const last = gaps[gaps.length - 1];
                if (last && last.x2 >= x1) { last.x2 = Math.max(last.x2, x2); } else { gaps.push({ x1, x2, what: 0x01 }); }
            }
            for (let i = first; i < records.length && timeOf(i) < end; ++i) {
                if (i % 8192 === 0) { await yieldTurn(undefined, { signal: abort }); }
                const time = timeOf(i);
                if (includeTimeSlots !== false) {
                    const x1 = Math.max(0, toX(time));
                    const x2 = blockEnd(i) === time ? x1 : Math.min(width, Math.ceil((blockEnd(i) - t0) / dt));
                    slots.set(`${x1}:${x2}`, { x1, x2, what: 0x17 });
                }
                if (!records[i].dataSize) { gapStart ??= time; } else {
                    closeGap(time);
                    gapStart = audio || image ? blockEnd(i) : undefined;
                }
            }
            if (range) { closeGap(Math.min(range.end, end)); }
            verify();
            if (includeTimeSlots !== false && first > 0 && blockEnd(first - 1) > start) {
                const x2 = Math.min(width, Math.ceil((blockEnd(first - 1) - t0) / dt));
                slots.set(`0:${x2}`, { x1: 0, x2, what: 0x17 });
            }
            return [...gaps, ...[...slots.values()].sort((a, b) => a.x1 - b.x1 || a.x2 - b.x2)];
        },
        dispose() {
            closed = true;
            if (fd !== undefined) {
                fs.closeSync(fd);
                fd = undefined;
            }
        },
    };
}

async function openLiveSource(filePath: string, streamName: string | undefined, context: SourceContext, readLayout?: () => ReturnType<typeof loadLayout>, metadir?: string, preview = false) {
    const lifetime = new AbortController();
    const signal = AbortSignal.any([lifetime.signal, context.signal]);
    const guidance = 'Check the recording and metadata paths, permissions, and producer layout.';
    function diagnostic(cause: unknown): StreamDiagnostic {
        const issue = fileDiagnostic(filePath, cause);
        return { ...issue, message: `${filePath}: ${issue.message}. ${guidance}` };
    }
    let layout: ReturnType<typeof loadLayout> | undefined;
    let error: StreamDiagnostic | undefined;
    let index: LiveSdsIndex | undefined;
    let bytes: Buffer | undefined;
    try {
        const selectedLayout = readLayout?.();
        const { bytes: capturedBytes, reset: _reset, ...capturedIndex } = await readLiveSdsIndex(filePath, signal);
        layout = selectedLayout;
        index = capturedIndex;
        bytes = capturedBytes;
    } catch (cause) {
        signal.throwIfAborted();
        error = diagnostic(cause);
    }
    async function prepare(records: LiveSdsIndex['records'], contents: Buffer | undefined, selectedLayout: ReturnType<typeof loadLayout> | undefined,
        start = 0) {
        const invalid = validateRecords(filePath, records, selectedLayout, start);
        const prefix = invalid ? records.slice(0, invalid.index) : records;
        const prompts = await loadSpeech(filePath, metadir, prefix, selectedLayout, signal, contents);
        signal.throwIfAborted();
        const reader = createReader(filePath, streamName, prefix, selectedLayout, contents, undefined, prompts);
        const issue: StreamDiagnostic | undefined = invalid && { severity: 'error', file: filePath, guidance: invalid.guidance,
            byteOffset: invalid.byteOffset, timeslot: invalid.timeslot,
            message: `${invalid.message}. ${guidance} ` +
                `Validated ${prefix.length} complete blocks before the failure; recording coverage is incomplete.` };
        return { reader, issue, invalid };
    }

    let prepared = await prepare(index?.records ?? [], bytes, layout);
    const layoutSignature = (selected: typeof layout) => JSON.stringify(selected, (_key, value: unknown) =>
        _key === 'metadataText' ? undefined : value instanceof Map ? [...value.entries()] : value);
    let layoutKey = layoutSignature(layout);
    error ??= prepared.issue;
    let timer: NodeJS.Timeout | undefined;
    let polling: Promise<void> | undefined;
    let finalizing: Promise<void> | undefined;
    let finalized = false;
    let finalizedTail: StreamDiagnostic | undefined;

    function canReadPrefix() {
        return preview && error && (error === prepared.issue || error === finalizedTail) && prepared.reader.blockClock().records.length > 0;
    }

    function schedule() {
        if (signal.aborted || finalizing || finalized) { return; }
        timer = setTimeout(() => {
            polling = refresh().finally(schedule);
        }, 250).unref();
    }

    async function refresh() {
        let changed = false;
        let resetPlayback = false;
        let nextError: StreamDiagnostic | undefined;
        const pending = index?.pending;
        try {
            const nextLayout = readLayout?.();
            const nextLayoutKey = layoutSignature(nextLayout);
            const { bytes, reset, ...next } = await readLiveSdsIndex(filePath, signal, index);
            resetPlayback = !index || reset || nextLayoutKey !== layoutKey;
            if (next.records !== index?.records || nextLayoutKey !== layoutKey) {
                // An append can change the previous last block's coverage and overlap checks.
                const start = resetPlayback ? 0 : Math.max(0, (index?.records.length ?? 0) - 1);
                if (!prepared.invalid || prepared.invalid.index >= start) {
                    prepared = await prepare(next.records, bytes, nextLayout, start);
                }
                layoutKey = nextLayoutKey;
                changed = true;
            }
            index = next;
            nextError = prepared.issue;
        } catch (cause) {
            if (signal.aborted) { return; }
            nextError = diagnostic(cause);
        }
        const errorChanged = JSON.stringify(nextError) !== JSON.stringify(error);
        error = nextError;
        const dataChanged = errorChanged || (changed && (!error || resetPlayback));
        if (dataChanged) {
            const range = error && !canReadPrefix() ? null : prepared.reader.catalogue().range;
            await context.notify('data', { ...(range ? { range } : {}), resetPlayback: resetPlayback || errorChanged,
                ...(changed && !resetPlayback && !errorChanged && !error ? { appendOnly: true, streamId } : {}) });
        }
        if (dataChanged || (!error && pending !== index?.pending)) { await context.notify('catalogue'); }
    }

    function current() {
        if (error !== undefined && !canReadPrefix()) { fail(error.message, 'readFailed'); }
        return prepared.reader;
    }

    schedule();
    return {
        catalogue() {
            const catalogue = prepared.reader.catalogue();
            const awaitingLayout = readLayout !== undefined && layoutKey === undefined;
            const count = index?.records.length ?? 0;
            const diagnostics: StreamDiagnostic | undefined = error ?? (index?.pending ? {
                severity: 'info', file: filePath, byteOffset: index.next.offset,
                ...(index.pendingTimeslot !== undefined ? { timeslot: index.pendingTimeslot } : {}),
                guidance: 'Wait for the writer to complete the trailing block.',
                message: `${index.pending} Validated ${count} complete ${count === 1 ? 'block' : 'blocks'}; recording coverage is incomplete.`,
            } : undefined);
            return {
                ...catalogue,
                ...(awaitingLayout ? { capabilities: [], signals: [], rangeScopes: [],
                    tree: catalogue.tree.map(group => ({ ...group, children: [] })) } : {}),
                ...(error && !canReadPrefix() ? { range: null } : {}),
                ...(diagnostics ? { diagnostics: [diagnostics] } : {}),
                streams: catalogue.streams.map(stream => ({
                    ...stream,
                    ...(error && !canReadPrefix() ? { status: 'error', error: error.message, start: undefined, end: undefined } : {}),
                    ...(error || index?.pending ? { blockCount: undefined } : {}),
                    ...(awaitingLayout ? { fields: [] } : {}),
                    ...(diagnostics ? { diagnostics: [diagnostics] } : {}),
                })),
            };
        },
        readAnalysisSamples: async (...args: Parameters<typeof prepared.reader.readAnalysisSamples>) => {
            const reader = current();
            const result = await reader.readAnalysisSamples(...args);
            if (current() !== reader) { fail('SDS data changed during analysis.', 'readFailed'); }
            return result;
        },
        statistics: async (...args: Parameters<typeof prepared.reader.statistics>) => {
            const reader = current();
            const result = await reader.statistics(...args);
            if (current() !== reader) { fail('SDS data changed during statistics.', 'readFailed'); }
            return result;
        },
        blockClock: () => current().blockClock(),
        fit: (...args: Parameters<typeof prepared.reader.fit>) => current().fit(...args),
        transition: (...args: Parameters<typeof prepared.reader.transition>) => current().transition(...args),
        timeSlot: (...args: Parameters<typeof prepared.reader.timeSlot>) => current().timeSlot(...args),
        cursor: (...args: Parameters<typeof prepared.reader.cursor>) => current().cursor(...args),
        inspect(...args: Parameters<typeof prepared.reader.inspect>) {
            const result = current().inspect(...args);
            if (result === null || (!error && index?.pending === undefined)) { return result; }
            const { blockCount: _blockCount, ...partial } = result;
            return partial;
        },
        media: async (...args: Parameters<typeof prepared.reader.media>) => {
            const reader = current();
            const result = await reader.media(...args);
            if (current() !== reader) { fail('SDS data changed during the media request.', 'readFailed'); }
            return result;
        },
        exportCapture: async (...args: Parameters<typeof prepared.reader.exportCapture>) => {
            if (error) { fail(error.message, 'readFailed'); }
            if (index?.pending) { fail('SDS capture has an incomplete trailing block; retry after the writer completes it.', 'readFailed'); }
            const reader = current();
            const result = await reader.exportCapture(...args);
            if (current() !== reader || index?.pending) { fail('SDS data changed during capture; retry the export.', 'readFailed'); }
            return result;
        },
        navigate: (...args: Parameters<typeof prepared.reader.navigate>) => current().navigate(...args),
        viewport: (...args: Parameters<typeof prepared.reader.viewport>) => current().viewport(...args),
        ranges: (...args: Parameters<typeof prepared.reader.ranges>) => current().ranges(...args),
        snapshot: (_request: Raster, { signal: requestSignal }: Context) => {
            requestSignal.throwIfAborted();
            signal.throwIfAborted();
            const { viewport, ranges, readAnalysisSamples } = current();
            return { viewport, ranges, readAnalysisSamples };
        },
        finalize() {
            return finalizing ??= (async () => {
                clearTimeout(timer);
                await polling;
                signal.throwIfAborted();
                await refresh();
                finalized = true;
                if (!error && index?.pending) {
                    error = finalizedTail = { severity: 'error', file: filePath, byteOffset: index.next.offset,
                        ...(index.pendingTimeslot !== undefined ? { timeslot: index.pendingTimeslot } : {}),
                        guidance: 'Check the transfer or recapture the recording.',
                        message: `${filePath}: finalized SDS recording has an incomplete trailing block. ${index.pending} Check the transfer or recapture the recording.` };
                    await context.notify('data', { resetPlayback: true });
                    await context.notify('catalogue');
                }
                if (error) { fail(error.message, 'readFailed'); }
            })();
        },
        async dispose() {
            lifetime.abort();
            clearTimeout(timer);
            await polling;
            await finalizing?.catch(() => {});
        },
    };
}

function requireMetadataPath(metadataPath: string) {
    if (typeof metadataPath !== 'string' || !path.isAbsolute(metadataPath)) {
        fail('Expected an absolute path to SDS metadata.', 'invalidRequest');
    }
}

function loadLayout(metadataPath: string, filePath: string, live = false) {
    requireMetadataPath(metadataPath);
    try {
        return readSdsLayout(metadataPath, filePath, live);
    } catch (error) {
        throw Object.assign(new Error(`Cannot load SDS metadata ${metadataPath}: ${error instanceof Error ? error.message : String(error)}`), { diagnosticFile: metadataPath });
    }
}
