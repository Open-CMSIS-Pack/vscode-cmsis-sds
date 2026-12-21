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
import { crc32, deflateSync } from 'node:zlib';
import { decodeImageFrameToRGBA } from '../sds/parser';

export const maxRasterBytes = 8 * 1024 * 1024;
const maxPixels = 1920 * 1080;

export function readRasterLayout(value: unknown, kind: 'image' | 'video') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) { throw new Error(`Expected an SDS ${kind} mapping`); }
    const allowed = ['pixel_format', 'width', 'height', 'stride_bytes', ...(kind === 'video' ? ['fps', 'codec'] : [])];
    const unsupported = Object.keys(value).find(key => !allowed.includes(key));
    if (unsupported) { throw new Error(`Unsupported SDS ${kind} field ${unsupported}`); }
    const { pixel_format: pixelFormat, width, height, stride_bytes: stride, fps, codec } = { ...value } as Record<string, unknown>;
    if (typeof width !== 'number' || typeof height !== 'number' || !Number.isInteger(width) || !Number.isInteger(height) ||
        width <= 0 || height <= 0 || width * height > maxPixels) {
        throw new Error(`Invalid SDS raster dimensions; maximum ${maxPixels} pixels`);
    }
    if (kind === 'video' && ((codec !== undefined && codec !== 'raw') || typeof fps !== 'number' || !Number.isFinite(fps) || fps <= 0)) {
        throw new Error('Expected raw SDS video with a positive fps');
    }
    const planar = pixelFormat === 'NV12' || pixelFormat === 'NV21';
    if (pixelFormat !== 'RAW8' && pixelFormat !== 'RGB565' && pixelFormat !== 'RGB888' && !planar) {
        throw new Error('Unsupported SDS raster pixel format');
    }
    const rowBytes = width * (pixelFormat === 'RGB888' ? 3 : pixelFormat === 'RGB565' ? 2 : 1);
    const strideBytes = stride === undefined ? rowBytes : stride;
    if (typeof strideBytes !== 'number' || !Number.isInteger(strideBytes) || strideBytes < rowBytes ||
        (planar && (width % 2 !== 0 || height % 2 !== 0 || strideBytes !== rowBytes))) {
        throw new Error('Invalid SDS raster stride or chroma dimensions');
    }
    const frameBytes = strideBytes * height * (planar ? 1.5 : 1);
    if (frameBytes > maxRasterBytes) { throw new Error('SDS raster frame exceeds the 8 MiB read limit'); }
    return { pixelFormat, width, height, frameBytes, strideBytes, rowBytes, fps: typeof fps === 'number' ? fps : undefined };
}

type RasterLayout = ReturnType<typeof readRasterLayout>;

export function previewSize(image: RasterLayout, limits?: unknown) {
    if (limits === undefined) { return { width: image.width, height: image.height }; }
    const width = limits && typeof limits === 'object' && 'width' in limits ? limits.width : undefined;
    const height = limits && typeof limits === 'object' && 'height' in limits ? limits.height : undefined;
    if (typeof width !== 'number' || typeof height !== 'number' || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
        throw Object.assign(new Error('Expected positive integer SDS preview dimensions.'), { code: 'invalidRequest' });
    }
    const scale = Math.min(1, width / image.width, height / image.height);
    return { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) };
}

function pngChunk(type: string, data: Buffer) {
    const chunk = Buffer.alloc(data.length + 12);
    chunk.writeUInt32BE(data.length);
    chunk.write(type, 4);
    data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
    return chunk;
}

function rasterRgba(image: RasterLayout, data: Buffer) {
    if (image.strideBytes !== image.rowBytes) {
        const packed = Buffer.alloc(image.rowBytes * image.height);
        for (let y = 0; y < image.height; y++) {
            data.copy(packed, y * image.rowBytes, y * image.strideBytes, y * image.strideBytes + image.rowBytes);
        }
        data = packed;
    }
    return decodeImageFrameToRGBA(data, image.width, image.height, image.pixelFormat);
}

/** Mean Rec.709 brightness on the shared analysis profile's 8-by-8 center-sampled grid. */
export function rasterLuma(image: RasterLayout, data: Buffer): number {
    const rgba = rasterRgba(image, data);
    let sum = 0;
    for (let y = 0; y < 8; y++) {
        const yy = Math.min(image.height - 1, Math.floor((y + 0.5) * image.height / 8));
        for (let x = 0; x < 8; x++) {
            const xx = Math.min(image.width - 1, Math.floor((x + 0.5) * image.width / 8));
            const offset = (yy * image.width + xx) * 4;
            sum += 0.2126 * rgba[offset] + 0.7152 * rgba[offset + 1] + 0.0722 * rgba[offset + 2];
        }
    }
    return sum / 64;
}

export function rasterPng(image: RasterLayout, data: Buffer, width: number, height: number, left = 0, cropWidth = width) {
    const rgba = rasterRgba(image, data);
    const row = cropWidth * 3 + 1;
    const pixels = Buffer.alloc(height * row);
    for (let y = 0; y < height; y++) {
        const yy = Math.floor(y * image.height / height) * image.width;
        for (let x = 0; x < cropWidth; x++) {
            const from = 4 * (yy + Math.floor((left + x) * image.width / width));
            const to = y * row + 1 + 3 * x;
            pixels[to] = rgba[from];
            pixels[to + 1] = rgba[from + 1];
            pixels[to + 2] = rgba[from + 2];
        }
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(cropWidth);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = 2;
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), pngChunk('IHDR', header),
        pngChunk('IDAT', deflateSync(pixels)), pngChunk('IEND', Buffer.alloc(0))]);
    return `data:image/png;base64,${png.toString('base64')}`;
}
