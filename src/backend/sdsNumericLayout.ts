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
import { parse } from 'yaml';
import { isSdsDataType, sdsDataTypeSize, SdsContentValue } from '../sds/types';
import { calculateMedianSampleFrequencyFromSdsFile } from '../sds/writer';
import { readRasterLayout } from './sdsRaster';

interface NumericField {
    descriptor: SdsContentValue & { value: string; classLabels?: ReadonlyMap<string, string>; dimensions?: { x: number; y: number; count: number } };
    byteOffset: number;
}

function mapping(value: unknown, keys: string[], location: string): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`${location} must be a mapping`);
    }
    const unexpected = Object.keys(value).find(key => !keys.includes(key));
    if (unexpected) { throw new Error(`Unsupported numeric metadata field ${location}.${unexpected}`); }
    return { ...value };
}

function text(value: unknown, location: string): string {
    if (typeof value !== 'string' || !value.trim()) { throw new Error(`${location} must be a nonempty string`); }
    return value;
}

function number(value: unknown, location: string, positive = false): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || (positive && value <= 0)) {
        throw new Error(`${location} must be a ${positive ? 'positive ' : ''}finite number`);
    }
    return value;
}

function readClasses(value: unknown) {
    const classes = new Map<string, ReadonlyMap<string, string>>();
    if (value === undefined) { return classes; }
    if (!Array.isArray(value)) { throw new Error('sds.classes must be an array'); }
    for (const item of value) {
        const entry = mapping(item, ['class', 'values', 'selection'], 'sds.classes');
        if (entry.selection !== undefined && entry.selection !== 'multiple' && entry.selection !== 'one-of') {
            throw new Error('Expected one-of or multiple class selection.');
        }
        const name = text(entry.class, 'sds.classes.class');
        if (classes.has(name)) { throw new Error(`Duplicate SDS class ${name}`); }
        if (!entry.values || typeof entry.values !== 'object' || Array.isArray(entry.values)) {
            throw new Error(`Expected a value mapping for SDS class ${name}`);
        }
        const labels = new Map<string, string>();
        for (const [index, label] of Object.entries(entry.values)) {
            if (!Number.isSafeInteger(Number(index)) || String(Number(index)) !== index ||
                typeof label !== 'string' || Buffer.byteLength(label) > 128) {
                throw new Error(`Invalid index or label for SDS class ${name} at ${index}`);
            }
            labels.set(index, label);
        }
        if (!labels.size) { throw new Error(`Empty SDS class ${name}`); }
        classes.set(name, labels);
    }
    return classes;
}

function readFields(value: unknown, section: string, classes: ReturnType<typeof readClasses>) {
    const location = `sds.${section}`;
    if (!Array.isArray(value)) { throw new Error(`${location} must be an array`); }
    if (value.length > 128) { throw new Error(`${location} exceeds the 128 field limit`); }
    let bytes = 0;
    const names = new Set<string>();
    const fields = value.map((item: unknown, index): NumericField => {
        const entry = `${location}[${index}]`;
        const field = mapping(item, ['value', 'type', 'unit', 'offset', 'scale', 'class', 'dim-x', 'dim-y'], entry);
        const name = text(field.value, `${entry}.value`);
        if (Buffer.byteLength(name) > 128) { throw new Error(`${entry}.value exceeds the 128-byte name limit`); }
        if (names.has(name) || name === '__proto__') { throw new Error(`Invalid or duplicate field name ${name} in ${location}`); }
        names.add(name);
        if (typeof field.type !== 'string' || !isSdsDataType(field.type)) {
            throw new Error(`${entry}.type must be a fixed-width SDS numeric type`);
        }
        const className = field.class === undefined ? undefined : text(field.class, `${entry}.class`);
        const classLabels = className === undefined ? undefined : classes.get(className);
        if (className !== undefined && (!classLabels || !field.type.endsWith('_t'))) {
            throw new Error(`Invalid class reference ${className} in ${entry}: expected a declared class and integer field`);
        }
        const scale = field.scale === undefined ? undefined : number(field.scale, `${entry}.scale`);
        const offset = field.offset === undefined ? undefined : number(field.offset, `${entry}.offset`);
        const x = field['dim-x'] ?? 1;
        const y = field['dim-y'] ?? 1;
        if (typeof x !== 'number' || typeof y !== 'number' || !Number.isSafeInteger(x) || !Number.isSafeInteger(y) ||
            x < 1 || y < 1 || x * y > 16384) {
            throw new Error(`${entry} dimensions must be positive safe integers with at most 16384 elements`);
        }
        const byteOffset = bytes;
        bytes += sdsDataTypeSize(field.type) * x * y;
        return {
            byteOffset,
            descriptor: {
                value: name,
                type: field.type,
                ...(x * y > 1 ? { dimensions: { x, y, count: x * y } } : {}),
                ...(field.unit === undefined ? {} : { unit: text(field.unit, `${entry}.unit`) }),
                ...(classLabels ? { classLabels } : {
                    ...(scale === undefined ? {} : { scale }),
                    ...(offset === undefined ? {} : { offset }),
                }),
            },
        };
    });
    return { fields, bytes };
}

function readPcm(value: unknown, sampleRate: number) {
    const audio = mapping(value, ['format', 'bit-depth', 'channels'], 'sds.content[0].audio');
    const bitDepth = audio['bit-depth'];
    const channels = audio.channels;
    if ((audio.format !== undefined && audio.format !== 'pcm') ||
        (bitDepth !== 8 && bitDepth !== 16 && bitDepth !== 24 && bitDepth !== 32)) {
        throw new Error('Expected raw 8-, 16-, 24-, or 32-bit PCM audio');
    }
    if (typeof channels !== 'number' || !Number.isInteger(channels) || channels < 1 || channels > 32 ||
        !Number.isInteger(sampleRate) || sampleRate * channels * (bitDepth / 8) > 0xffffffff) {
        throw new Error('Invalid PCM channels or sample-frequency');
    }
    return { format: 'pcm' as const, bitDepth, channels, sampleRate };
}

export function readSdsLayout(metadataPath: string, filePath: string, live = false) {
    const maxMetadataBytes = 256 * 1024;
    const fd = fs.openSync(metadataPath, 'r');
    try {
        const before = live ? fs.fstatSync(fd, { bigint: true }) : undefined;
        if (before && !before.isFile()) { throw new Error('Expected a regular SDS metadata file'); }
        const buffer = Buffer.alloc(maxMetadataBytes + 1);
        let length = 0;
        while (length < buffer.length) {
            const read = fs.readSync(fd, buffer, length, buffer.length - length, length);
            if (!read) { break; }
            length += read;
        }
        if (length > maxMetadataBytes) { throw new Error('Metadata exceeds the 256 KiB limit'); }
        if (before) {
            const after = fs.fstatSync(fd, { bigint: true });
            const named = fs.statSync(metadataPath, { bigint: true });
            if (BigInt(length) !== before.size || before.size !== after.size || before.mtimeNs !== after.mtimeNs ||
                before.ctimeNs !== after.ctimeNs || after.dev !== named.dev || after.ino !== named.ino ||
                after.size !== named.size || after.mtimeNs !== named.mtimeNs || after.ctimeNs !== named.ctimeNs) {
                throw new Error('SDS metadata changed during capture');
            }
        }
        const metadataText = buffer.toString('utf8', 0, length);
        const root = mapping(parse(metadataText, { maxAliasCount: 0 }), ['sds'], 'metadata');
        const sds = mapping(root.sds, ['name', 'description', 'tick-frequency', 'sample-frequency', 'header', 'content', 'classes'], 'sds');
        const tickFrequency = sds['tick-frequency'] === undefined ? 1000 : number(sds['tick-frequency'], 'sds.tick-frequency', true);
        const first: unknown = Array.isArray(sds.content) ? sds.content[0] : undefined;
        const pcm = first !== null && typeof first === 'object' && Object.prototype.hasOwnProperty.call(first, 'audio');
        const rasterKind = first !== null && typeof first === 'object' && (Object.prototype.hasOwnProperty.call(first, 'image') ? 'image' :
            Object.prototype.hasOwnProperty.call(first, 'video') ? 'video' : undefined);
        if ((pcm || rasterKind) && ((pcm && sds['sample-frequency'] === undefined) ||
            !Array.isArray(sds.content) || sds.content.length !== 1 || sds.classes !== undefined ||
            (sds.header !== undefined && (!Array.isArray(sds.header) || sds.header.length !== 0)))) {
            throw new Error('Media requires one descriptor without header fields or classes; PCM requires an explicit sample-frequency');
        }
        if (live && !rasterKind && sds['sample-frequency'] === undefined) {
            throw new Error('Live numeric SDS requires an explicit sds.sample-frequency');
        }
        const classes = readClasses(sds.classes);
        const header = readFields(sds.header === undefined ? [] : sds.header, 'header', classes);
        const numeric = pcm || rasterKind ? undefined : readFields(sds.content, 'content', classes);
        if (numeric && !numeric.bytes) { throw new Error('sds.content must contain at least one numeric field'); }
        const raster = rasterKind ? readRasterLayout(mapping(first, [rasterKind], 'sds.content[0]')[rasterKind], rasterKind) : undefined;
        const sampleFrequency = number(sds['sample-frequency'] === undefined
            ? raster?.fps ?? (raster ? tickFrequency : calculateMedianSampleFrequencyFromSdsFile(filePath, tickFrequency))
            : sds['sample-frequency'], 'sds.sample-frequency', true);
        const audio = pcm ? readPcm(mapping(first, ['audio'], 'sds.content[0]').audio, sampleFrequency) : undefined;
        const content = audio ? { bytes: audio.channels * (audio.bitDepth / 8), fields: [] } :
            raster ? { bytes: raster.frameBytes, fields: [] } : numeric;
        if (!content) { throw new Error('Expected a numeric or media SDS layout'); }
        return {
            header, content, tickFrequency, sampleFrequency, audio, raster, metadataText,
            classes: Array.isArray(sds.classes) ? sds.classes.map(entry => ({
                name: String(entry.class), selection: entry.selection ?? 'one-of', values: entry.values,
            })) : [],
            name: sds.name === undefined ? undefined : text(sds.name, 'sds.name'),
            description: sds.description === undefined ? undefined : text(sds.description, 'sds.description'),
        };
    } finally {
        fs.closeSync(fd);
    }
}
