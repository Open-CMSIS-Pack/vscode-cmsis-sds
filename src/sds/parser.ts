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

/**
 * SDS Binary File Parser
 *
 * Reads .sds binary files according to the SDS Framework specification.
 * File format: sequence of records, each containing:
 *   - timestamp  (uint32, little-endian)
 *   - data_size  (uint32, little-endian)
 *   - data       (data_size bytes of raw binary data)
 */

import * as fs from 'fs';
import {
    SdsRecord,
    SdsParsedFile,
    SdsDecodedSample,
    SdsDecodedFrame,
    SdsMetadata,
    SdsContentValue,
    SdsDataType,
    sdsBaseDataType,
    sdsDataTypeSize,
    sdsFrameSize,
    detectMediaType
} from './types';

/** Record header size: timestamp (4 bytes) + data_size (4 bytes) */
const RECORD_HEADER_SIZE = 8;

export interface SdsRecordIndexEntry {
    recordIndex: number;
    timestamp: number;
    dataSize: number;
    dataOffset: number;
}

export interface ParseSdsOptions {
    strict?: boolean;
}

const DEFAULT_PARSE_SDS_OPTIONS: Required<ParseSdsOptions> = {
    strict: true,
};

/**
 * Parse an SDS binary file into memory.
 */
export function parseSdsFile(filePath: string, options: ParseSdsOptions = DEFAULT_PARSE_SDS_OPTIONS): SdsParsedFile {
    const buffer = fs.readFileSync(filePath);
    return parseSdsBuffer(buffer, filePath, options);
}

/**
 * Parse an SDS binary buffer.
 */
export function parseSdsBuffer(buffer: Buffer, filePath: string = '', options: ParseSdsOptions = DEFAULT_PARSE_SDS_OPTIONS): SdsParsedFile {
    const strict = options.strict ?? DEFAULT_PARSE_SDS_OPTIONS.strict;
    const records: SdsRecord[] = [];
    const warnings: string[] = [];
    let offset = 0;
    let totalDataSize = 0;

    while (offset < buffer.length) {
        const recordOffset = offset;
        const remainingHeaderBytes = buffer.length - offset;
        if (remainingHeaderBytes < RECORD_HEADER_SIZE) {
            const warning = `Corrupt SDS record at offset ${recordOffset}: incomplete header (${remainingHeaderBytes} of ${RECORD_HEADER_SIZE} bytes available)`;
            if (strict) {
                throw new Error(warning);
            }
            warnings.push(warning);
            break;
        }

        const timestamp = buffer.readUInt32LE(offset);
        const dataSize = buffer.readUInt32LE(offset + 4);
        offset += RECORD_HEADER_SIZE;

        if (offset + dataSize > buffer.length) {
            const warning = `Corrupt SDS record at offset ${recordOffset}: truncated payload (${buffer.length - offset} of ${dataSize} bytes available)`;
            if (strict) {
                throw new Error(warning);
            }
            warnings.push(warning);
            break;
        }

        const data = Buffer.alloc(dataSize);
        buffer.copy(data, 0, offset, offset + dataSize);
        records.push({ timestamp, dataSize, data });
        totalDataSize += dataSize;
        offset += dataSize;
    }

    let durationMs = 0;
    if (records.length >= 2) {
        durationMs = records[records.length - 1].timestamp - records[0].timestamp;
    }

    return {
        filePath,
        records,
        totalDataSize,
        totalRecords: records.length,
        durationMs,
        ...(warnings.length > 0 ? { warnings } : {}),
    };
}

/**
 * Read a single value from a buffer at the given offset, according to data type.
 */
function readValue(buf: Buffer, offset: number, type: SdsDataType): number {
    switch (type) {
        case 'uint8_t':
            return buf.readUInt8(offset);
        case 'int8_t':
            return buf.readInt8(offset);
        case 'uint16_t':
            return buf.readUInt16LE(offset);
        case 'int16_t':
            return buf.readInt16LE(offset);
        case 'uint32_t':
            return buf.readUInt32LE(offset);
        case 'int32_t':
            return buf.readInt32LE(offset);
        case 'float':
            return buf.readFloatLE(offset);
        case 'double':
            return buf.readDoubleLE(offset);
        default:
            return buf.readUInt32LE(offset);
    }
}

export function sdsFrameTimestamp(timestamp: number, tickFreq: number, subFrameOffsetSeconds: number): number {
    return timestamp + Math.round(subFrameOffsetSeconds * tickFreq);
}

export function decodeRecordFrame(
    record: SdsRecord,
    content: SdsContentValue[],
    tickFreq: number,
    index: number,
    byteOffset: number,
    subFrameOffsetSeconds: number
): SdsDecodedSample {
    const values: { [channelName: string]: number } = {};
    let currentOffset = byteOffset;
    const timestamp = sdsFrameTimestamp(record.timestamp, tickFreq, subFrameOffsetSeconds);

    for (const ch of content) {
        const baseType = sdsBaseDataType(ch.type);
        if (!baseType) { continue; }
        const typeSize = sdsDataTypeSize(baseType);

        if (ch.value) {
            if (currentOffset + typeSize <= record.data.length) {
                const raw = readValue(record.data, currentOffset, baseType);
                const scale = ch.scale ?? 1.0;
                const offset = ch.offset ?? 0;
                values[ch.value] = raw * scale + offset;
            }
        }
        currentOffset += typeSize;
    }

    return {
        timestamp,
        timeSeconds: timestamp / tickFreq,
        values,
        index,
    };
}

/**
 * Decode one SDS record into one sample.
 */
export function decodeRecord(
    record: SdsRecord,
    content: SdsContentValue[],
    tickFreq: number = 1000,
    index: number = 0
): SdsDecodedSample {
    return decodeRecordFrame(record, content, tickFreq, index, 0, 0);
}

/**
 * Decode all records in a parsed file, extracting each frame's channel values.
 * When a record contains multiple frames, they are expanded into separate samples.
 */
export function decodeAllRecords(
    parsed: SdsParsedFile,
    metadata: SdsMetadata
): SdsDecodedSample[] {
    const content = metadata.sds.content;
    const tickFreq = metadata.sds['tick-frequency'] ?? 1000;
    const frequency = metadata.sds['sample-frequency'] ?? 100;
    const frameBytes = sdsFrameSize(content);
    const samples: SdsDecodedSample[] = [];
    let sampleIndex = 0;

    for (const record of parsed.records) {
        // A record may contain multiple frames
        const frameCount = frameBytes > 0 ? Math.floor(record.data.length / frameBytes) : 0;

        for (let f = 0; f < frameCount; f++) {
            // Calculate time: base timestamp + sub-frame offset
            const subFrameOffset = frameCount > 1 ? f / frequency : 0;
            samples.push(decodeRecordFrame(record, content, tickFreq, sampleIndex, f * frameBytes, subFrameOffset));
            sampleIndex++;
        }
    }

    return samples;
}

/**
 * Get summary statistics for a parsed SDS file.
 */
export function getSdsFileStats(parsed: SdsParsedFile, tickFrequency: number = 1000) {
    const records = parsed.records;
    if (records.length === 0) {
        return {
            fileSize: 0,
            totalRecords: 0,
            recordingTimeSeconds: 0,
            avgBlockSize: 0,
            minBlockSize: 0,
            maxBlockSize: 0,
            dataRate: 0,
        };
    }

    const sizes = records.map(r => r.dataSize);
    const totalData = sizes.reduce((a, b) => a + b, 0);
    const startTs = records[0].timestamp;
    const endTs = records[records.length - 1].timestamp;
    const durationTicks = endTs - startTs;
    const durationSec = durationTicks / tickFrequency;

    return {
        fileSize: parsed.totalDataSize + records.length * RECORD_HEADER_SIZE,
        totalRecords: records.length,
        recordingTimeSeconds: durationSec,
        recordingIntervalMs: records.length > 1
            ? durationSec * 1000 / (records.length - 1)
            : 0,
        avgBlockSize: Math.round(totalData / records.length),
        minBlockSize: sizes.reduce((a, b) => Math.min(a, b), Infinity),
        maxBlockSize: sizes.reduce((a, b) => Math.max(a, b), -Infinity),
        dataRate: durationSec > 0 ? Math.round(totalData / durationSec) : 0,
    };
}

/**
 * Decode records as raw media frames (image, video, audio).
 * Each record's data buffer is preserved as-is.
 */
export function decodeMediaFrames(
    parsed: SdsParsedFile,
    metadata: SdsMetadata
): SdsDecodedFrame[] {
    const tickFreq = metadata.sds['tick-frequency'] ?? 1000;
    const mediaType = detectMediaType(metadata);
    const frames: SdsDecodedFrame[] = [];

    for (let i = 0; i < parsed.records.length; i++) {
        const record = parsed.records[i];
        frames.push({
            timestamp: record.timestamp,
            timeSeconds: record.timestamp / tickFreq,
            frameIndex: i,
            data: record.data,
            mediaType,
        });
    }

    return frames;
}

/**
 * Decode an image frame from raw pixel data to RGBA.
 * Returns a Uint8Array of width*height*4 bytes (RGBA8888).
 */
export function decodeImageFrameToRGBA(
    data: Buffer,
    width: number,
    height: number,
    pixelFormat: string
): Uint8Array {
    const expectedSize = width * height;
    const rgba = new Uint8Array(expectedSize * 4);

    switch (pixelFormat) {
        case 'RGB888': {
            for (let i = 0; i < expectedSize; i++) {
                if (i * 3 + 2 < data.length) {
                    rgba[i * 4 + 0] = data[i * 3 + 0];
                    rgba[i * 4 + 1] = data[i * 3 + 1];
                    rgba[i * 4 + 2] = data[i * 3 + 2];
                }
                rgba[i * 4 + 3] = 255;
            }
            break;
        }
        case 'RAW8': {
            for (let i = 0; i < expectedSize; i++) {
                if (i < data.length) {
                    rgba[i * 4 + 0] = data[i];
                    rgba[i * 4 + 1] = data[i];
                    rgba[i * 4 + 2] = data[i];
                }
                rgba[i * 4 + 3] = 255;
            }
            break;
        }
        case 'RGB565': {
            for (let i = 0; i < expectedSize; i++) {
                if (i * 2 + 1 < data.length) {
                    const pixel = data[i * 2] | (data[i * 2 + 1] << 8);
                    rgba[i * 4 + 0] = ((pixel >> 11) & 0x1F) * 255 / 31;
                    rgba[i * 4 + 1] = ((pixel >> 5) & 0x3F) * 255 / 63;
                    rgba[i * 4 + 2] = (pixel & 0x1F) * 255 / 31;
                }
                rgba[i * 4 + 3] = 255;
            }
            break;
        }
        case 'NV12':
        case 'NV21': {
            // Y plane = width*height bytes, UV plane = width*height/2 bytes interleaved
            const yPlaneSize = expectedSize;
            for (let row = 0; row < height; row++) {
                for (let col = 0; col < width; col++) {
                    const yIdx = row * width + col;
                    const uvRow = Math.floor(row / 2);
                    const uvCol = Math.floor(col / 2);
                    const uvIdx = yPlaneSize + uvRow * width + uvCol * 2;

                    const y = yIdx < data.length ? data[yIdx] : 0;
                    let u: number, v: number;
                    if (pixelFormat === 'NV12') {
                        u = uvIdx < data.length ? data[uvIdx] : 128;
                        v = uvIdx + 1 < data.length ? data[uvIdx + 1] : 128;
                    } else {
                        v = uvIdx < data.length ? data[uvIdx] : 128;
                        u = uvIdx + 1 < data.length ? data[uvIdx + 1] : 128;
                    }

                    const pixelIdx = (row * width + col) * 4;
                    rgba[pixelIdx + 0] = clamp(y + 1.402 * (v - 128));
                    rgba[pixelIdx + 1] = clamp(y - 0.344136 * (u - 128) - 0.714136 * (v - 128));
                    rgba[pixelIdx + 2] = clamp(y + 1.772 * (u - 128));
                    rgba[pixelIdx + 3] = 255;
                }
            }
            break;
        }
        default: {
            // Fallback: BAYER/treat as grayscale
            for (let i = 0; i < expectedSize; i++) {
                if (i < data.length) {
                    rgba[i * 4 + 0] = data[i];
                    rgba[i * 4 + 1] = data[i];
                    rgba[i * 4 + 2] = data[i];
                }
                rgba[i * 4 + 3] = 255;
            }
            break;
        }
    }

    return rgba;
}

/**
 * Decode PCM audio data to float arrays (one per channel, values in -1..1).
 */
export function decodeAudioBlock(
    data: Buffer,
    _sampleRate: number,
    bitDepth: number,
    audioChannels: number
): Float32Array[] {
    const bytesPerSample = Math.ceil(bitDepth / 8);
    const totalSamples = Math.floor(data.length / (bytesPerSample * audioChannels));
    const channels: Float32Array[] = [];

    for (let ch = 0; ch < audioChannels; ch++) {
        channels.push(new Float32Array(totalSamples));
    }

    for (let i = 0; i < totalSamples; i++) {
        for (let ch = 0; ch < audioChannels; ch++) {
            const offset = (i * audioChannels + ch) * bytesPerSample;
            let sample: number;

            switch (bitDepth) {
                case 8:
                    sample = (data.readUInt8(offset) - 128) / 128;
                    break;
                case 16:
                    sample = offset + 1 < data.length
                        ? data.readInt16LE(offset) / 32768
                        : 0;
                    break;
                case 24:
                    if (offset + 2 < data.length) {
                        const val = data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16);
                        sample = (val > 0x7FFFFF ? val - 0x1000000 : val) / 8388608;
                    } else {
                        sample = 0;
                    }
                    break;
                case 32:
                    sample = offset + 3 < data.length
                        ? data.readFloatLE(offset)
                        : 0;
                    break;
                default:
                    sample = 0;
            }

            channels[ch][i] = sample;
        }
    }

    return channels;
}

/**
 * Streaming record iterator — yields records one at a time without loading all into memory.
 * Useful for large video/audio files.
 */
export function* parseSdsRecordIterator(filePath: string, options: ParseSdsOptions = DEFAULT_PARSE_SDS_OPTIONS): Generator<SdsRecord & { recordIndex: number }> {
    const strict = options.strict ?? DEFAULT_PARSE_SDS_OPTIONS.strict;
    const fd = fs.openSync(filePath, 'r');
    const headerBuf = Buffer.alloc(RECORD_HEADER_SIZE);
    let position = 0;
    let index = 0;

    try {
        const fileSize = fs.fstatSync(fd).size;

        while (position < fileSize) {
            const recordOffset = position;
            const remainingHeaderBytes = fileSize - position;
            if (remainingHeaderBytes < RECORD_HEADER_SIZE) {
                const warning = `Corrupt SDS record at offset ${recordOffset}: incomplete header (${remainingHeaderBytes} of ${RECORD_HEADER_SIZE} bytes available)`;
                if (strict) {
                    throw new Error(warning);
                }
                break;
            }

            // Read record header
            const headerRead = fs.readSync(fd, headerBuf, 0, RECORD_HEADER_SIZE, position);
            if (headerRead < RECORD_HEADER_SIZE) {
                throw new Error(`Corrupt SDS record at offset ${recordOffset}: incomplete header (${headerRead} of ${RECORD_HEADER_SIZE} bytes read)`);
            }

            const timestamp = headerBuf.readUInt32LE(0);
            const dataSize = headerBuf.readUInt32LE(4);
            position += RECORD_HEADER_SIZE;

            if (position + dataSize > fileSize) {
                const warning = `Corrupt SDS record at offset ${recordOffset}: truncated payload (${fileSize - position} of ${dataSize} bytes available)`;
                if (strict) {
                    throw new Error(warning);
                }
                break;
            }

            // Read record data
            const dataBuf = Buffer.alloc(dataSize);
            const dataRead = fs.readSync(fd, dataBuf, 0, dataSize, position);
            if (dataRead < dataSize) {
                throw new Error(`Corrupt SDS record at offset ${recordOffset}: truncated payload (${dataRead} of ${dataSize} bytes read)`);
            }

            position += dataSize;
            yield { timestamp, dataSize, data: dataBuf, recordIndex: index };
            index++;
        }
    } finally {
        fs.closeSync(fd);
    }
}

/**
 * Build a lightweight index of SDS records using only headers.
 * This avoids loading all record payloads into memory.
 */
export function indexSdsRecords(filePath: string, options: ParseSdsOptions & { maxRecords?: number } = DEFAULT_PARSE_SDS_OPTIONS): SdsRecordIndexEntry[] {
    const fd = fs.openSync(filePath, 'r');
    try {
        const { records, pendingTail, next } = scanSdsRecordIndex(fd, undefined, options.maxRecords);
        if (pendingTail && (options.strict ?? DEFAULT_PARSE_SDS_OPTIONS.strict)) {
            const { kind, available, required } = pendingTail;
            const reason = kind === 'header' ? 'incomplete header' : 'truncated payload';
            throw new Error(`Corrupt SDS record at offset ${next.offset}: ${reason} (${available} of ${required} bytes available)`);
        }
        return records;
    } finally {
        fs.closeSync(fd);
    }
}

interface SdsIndexPosition {
    offset: number;
    recordIndex: number;
}

interface SdsIndexScan {
    records: SdsRecordIndexEntry[];
    next: SdsIndexPosition;
    pendingTail?: { kind: 'header' | 'payload'; available: number; required: number };
}

/** Scan complete records from an open file or captured bytes. Verify the retained prefix before resuming. */
export function scanSdsRecordIndex(source: number | Buffer, from: SdsIndexPosition = { offset: 0, recordIndex: 0 }, maxRecords = Infinity): SdsIndexScan {
    const fileSize = typeof source === 'number' ? fs.fstatSync(source).size : source.length;
    let { offset, recordIndex } = from;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > fileSize || !Number.isSafeInteger(recordIndex) || recordIndex < 0) {
        throw new Error(`Invalid SDS index position ${offset} (record ${recordIndex}) for file size ${fileSize}`);
    }
    const header = Buffer.alloc(RECORD_HEADER_SIZE);
    const records: SdsRecordIndexEntry[] = [];
    while (offset < fileSize) {
        const remaining = fileSize - offset;
        if (remaining < RECORD_HEADER_SIZE) {
            return { records, next: { offset, recordIndex }, pendingTail: { kind: 'header', available: remaining, required: RECORD_HEADER_SIZE } };
        }
        const read = typeof source === 'number' ? fs.readSync(source, header, 0, RECORD_HEADER_SIZE, offset) :
            source.copy(header, 0, offset, offset + RECORD_HEADER_SIZE);
        if (read < RECORD_HEADER_SIZE) {
            throw new Error(`Corrupt SDS record at offset ${offset}: incomplete header (${read} of ${RECORD_HEADER_SIZE} bytes read)`);
        }
        const timestamp = header.readUInt32LE(0);
        const dataSize = header.readUInt32LE(4);
        const dataOffset = offset + RECORD_HEADER_SIZE;
        if (dataSize > fileSize - dataOffset) {
            return { records, next: { offset, recordIndex }, pendingTail: { kind: 'payload', available: fileSize - dataOffset, required: dataSize } };
        }
        if (recordIndex >= maxRecords) {
            throw new Error(`SDS record index exceeds the ${maxRecords}-record limit at byte ${offset}.`);
        }
        records.push({ recordIndex, timestamp, dataSize, dataOffset });
        offset = dataOffset + dataSize;
        recordIndex++;
    }
    return { records, next: { offset, recordIndex } };
}

function clamp(value: number): number {
    return Math.max(0, Math.min(255, Math.round(value)));
}
