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

// Adapted from CMSIS-SystemAnalyzer speech-prompts.js (Apache-2.0):
// examples/backends/sds-backend at 6c337358bd84085233c35ccd7641419d65a311ca.
import fs, { type FileHandle } from 'node:fs/promises';
import path from 'node:path';

export interface SpeechPrompt { time: number; end: number; display: string }
export interface SpeechPromptBlock { time: number; end: number; count: number; dataOffset: number }
export interface SpeechPromptOptions {
    recordingPath: string;
    metadir?: string;
    sampleRate: number;
    channels: number;
    bitDepth: number;
    recordBytes: number;
    start: number;
    blocks: readonly SpeechPromptBlock[];
    /** Read from an immutable recording snapshot; offsets are absolute file offsets. */
    readBytes?: (offset: number, size: number) => Buffer;
}

const maxManifestBytes = 1024 * 1024;
const maxPrompts = 16384;
const maxWaveChunks = 4096;
const component = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_'-]*$/u;

async function readAt(file: FileHandle, size: number, offset: number, signal?: AbortSignal): Promise<Buffer> {
    const bytes = Buffer.alloc(size);
    for (let done = 0; done < size;) {
        signal?.throwIfAborted();
        const { bytesRead } = await file.read(bytes, done, size - done, offset + done);
        if (!bytesRead) { throw new Error('Truncated speech fixture.'); }
        done += bytesRead;
    }
    signal?.throwIfAborted();
    return bytes;
}

async function sessionFor(recordingPath: string, signal?: AbortSignal) {
    const file = await fs.open(path.join(path.dirname(recordingPath), 'sessions.tsv'), 'r');
    try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > maxManifestBytes) { return; }
        const [header, ...lines] = (await readAt(file, stat.size, 0, signal)).toString('utf8')
            .replace(/^\uFEFF/, '').split(/\r?\n/);
        const fields = header.split('\t');
        if (new Set(fields).size !== fields.length ||
            !['sds', 'voice', 'prompt_order', 'silence_ms'].every(key => fields.includes(key))) { return; }
        const name = path.basename(recordingPath);
        const matches = lines.map(line => line.split('\t')).filter(row => row[fields.indexOf('sds')] === name);
        if (matches.length !== 1 || matches[0].length !== fields.length) { return; }
        const value = (key: string) => matches[0][fields.indexOf(key)];
        const voice = value('voice'), words = value('prompt_order').trim().split(/\s+/);
        if (!component.test(voice) || words.length > maxPrompts || !words.every(word => component.test(word)) ||
            !/^\d+(?:\.\d+)?$/.test(value('silence_ms'))) { return; }
        return { voice, words, silenceMs: Number(value('silence_ms')) };
    } finally { await file.close(); }
}

function contained(root: string, target: string): boolean {
    const relative = path.relative(root, target);
    return !!relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

async function clipFrames(root: string, voice: string, word: string, options: SpeechPromptOptions, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const clip = await fs.realpath(path.join(root, voice, word, voice + '_nohash_0.wav'));
    if (!contained(root, clip)) { return; }
    const file = await fs.open(clip, 'r');
    try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size < 12) { return; }
        const header = await readAt(file, 12, 0, signal);
        const limit = 8 + header.readUInt32LE(4);
        if (header.toString('latin1', 0, 4) !== 'RIFF' || header.toString('latin1', 8) !== 'WAVE' || limit !== stat.size) { return; }
        let format = false, frames: number | undefined, chunks = 0;
        for (let at = 12; at < limit;) {
            if (++chunks > maxWaveChunks || at + 8 > limit) { return; }
            const chunk = await readAt(file, 8, at, signal);
            const id = chunk.toString('latin1', 0, 4), size = chunk.readUInt32LE(4), data = at + 8;
            at = data + size + size % 2;
            if (at > limit) { return; }
            if (id === 'fmt ') {
                if (format || size < 16) { return; }
                const fmt = await readAt(file, 16, data, signal);
                if (fmt.readUInt16LE(0) !== 1 || fmt.readUInt16LE(2) !== options.channels ||
                    fmt.readUInt32LE(4) !== options.sampleRate || fmt.readUInt16LE(14) !== options.bitDepth ||
                    fmt.readUInt16LE(12) !== options.recordBytes || fmt.readUInt32LE(8) !== options.sampleRate * options.recordBytes) { return; }
                format = true;
            } else if (id === 'data') {
                if (!format || frames !== undefined || !size || size % options.recordBytes) { return; }
                frames = size / options.recordBytes;
            }
        }
        const after = await file.stat();
        return stat.size === after.size && stat.mtimeMs === after.mtimeMs && stat.ctimeMs === after.ctimeMs ? frames : undefined;
    } finally { await file.close(); }
}

async function matchesRecording(options: SpeechPromptOptions, frames: number, signal?: AbortSignal): Promise<boolean> {
    const { sampleRate, recordBytes, blocks, start } = options;
    const atFrame = (time: number, frame: number) => Number.isFinite(time) &&
        Math.abs(time - (start + frame / sampleRate)) < 1e-9 + Number.EPSILON * Math.max(1, Math.abs(time)) * 4;
    let recorded = 0, previousEnd = 0;
    for (const block of blocks) {
        signal?.throwIfAborted();
        const endOffset = block.dataOffset + block.count * recordBytes;
        if (!Number.isSafeInteger(block.count) || block.count < 1 || !Number.isSafeInteger(block.dataOffset) ||
            block.dataOffset < previousEnd || !Number.isSafeInteger(endOffset) || !atFrame(block.time, recorded)) { return false; }
        recorded += block.count;
        if (!Number.isSafeInteger(recorded) || !atFrame(block.end, recorded)) { return false; }
        previousEnd = endOffset;
    }
    const last = blocks[blocks.length - 1], padding = recorded - frames;
    if (padding < 0 || padding >= last.count) { return false; }
    const offset = last.dataOffset + (last.count - padding) * recordBytes;
    const file = options.readBytes ? undefined : await fs.open(options.recordingPath, 'r');
    try {
        const stat = await file?.stat();
        if (stat && (!stat.isFile() || previousEnd > stat.size)) { return false; }
        for (let n = 0; n < padding * recordBytes; n += 65536) {
            signal?.throwIfAborted();
            const size = Math.min(65536, padding * recordBytes - n);
            const bytes = options.readBytes ? options.readBytes(offset + n, size) : await readAt(file!, size, offset + n, signal);
            if (bytes.length !== size || bytes.some(byte => byte !== 0)) { return false; }
        }
        const after = await file?.stat();
        return !stat || (stat.size === after!.size && stat.mtimeMs === after!.mtimeMs && stat.ctimeMs === after!.ctimeMs);
    } finally { await file?.close(); }
}

/** Optional upstream speech fixtures use sessions.tsv and metadir/tts-model-vocab. Times are seconds. */
export async function readSpeechPrompts(options: SpeechPromptOptions, signal?: AbortSignal): Promise<SpeechPrompt[]> {
    signal?.throwIfAborted();
    const { metadir, sampleRate, channels, bitDepth, recordBytes, start, blocks } = options;
    if (!metadir || !path.isAbsolute(metadir) || !path.isAbsolute(options.recordingPath) ||
        !Number.isSafeInteger(sampleRate) || sampleRate <= 0 || !Number.isSafeInteger(channels) || channels < 1 ||
        ![8, 16, 24, 32].includes(bitDepth) || recordBytes !== channels * bitDepth / 8 ||
        !Number.isFinite(start) || !blocks.length) { return []; }
    try {
        const session = await sessionFor(options.recordingPath, signal);
        if (!session) { return []; }
        const pause = session.silenceMs * sampleRate / 1000;
        if (!Number.isSafeInteger(pause)) { return []; }
        const directory = await fs.realpath(metadir);
        const root = await fs.realpath(path.join(directory, 'tts-model-vocab'));
        if (!contained(directory, root)) { return []; }
        const clips = new Map<string, number | undefined>(), prompts: SpeechPrompt[] = [];
        const time = (frame: number) => start + frame / sampleRate;
        let frame = pause;
        for (const word of session.words) {
            signal?.throwIfAborted();
            if (!clips.has(word)) { clips.set(word, await clipFrames(root, session.voice, word, options, signal)); }
            const length = clips.get(word);
            if (!length || !Number.isSafeInteger(frame + length + pause) || !Number.isFinite(time(frame + length))) { return []; }
            prompts.push({ time: time(frame), end: time(frame + length), display: word });
            frame += length + pause;
        }
        const matches = await matchesRecording(options, frame, signal);
        signal?.throwIfAborted();
        return matches ? prompts : [];
    } catch {
        // Missing or inconsistent optional fixtures must not prevent ordinary SDS viewing.
        signal?.throwIfAborted();
        return [];
    }
}
