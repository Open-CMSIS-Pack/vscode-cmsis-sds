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
import path from 'node:path';

export const speechIntervals = [
    { kind: 'interval', time: 2.125, end: 2.375, display: 'alpha' },
    { kind: 'interval', time: 2.5, end: 2.875, display: 'beta' },
];

function pcm(values: number[]) {
    const data = Buffer.alloc(values.length * 2);
    values.forEach((value, i) => data.writeInt16LE(value, i * 2));
    return data;
}
function block(tick: number, values: number[]) {
    const data = pcm(values), bytes = Buffer.alloc(8 + data.length);
    bytes.writeUInt32LE(tick); bytes.writeUInt32LE(data.length, 4); data.copy(bytes, 8);
    return bytes;
}
function wav(values: number[]) {
    const data = pcm(values), bytes = Buffer.alloc(44 + data.length);
    bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
    bytes.writeUInt32LE(8, 24); bytes.writeUInt32LE(16, 28); bytes.writeUInt16LE(2, 32);
    bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(data.length, 40); data.copy(bytes, 44);
    return bytes;
}

/** Small, exactly representable clock: 8 Hz PCM, 125 ms pauses, one final padding frame. */
export function createSpeechFixture(directory: string, names = ['mic.session.0.sds']) {
    const metadir = path.join(directory, 'metadata');
    for (const [word, samples] of [['alpha', [100, 200]], ['beta', [300, 400, 500]]] as const) {
        const target = path.join(metadir, 'tts-model-vocab', 'voice', word, 'voice_nohash_0.wav');
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, wav([...samples]));
    }
    const first = block(2000, [0, 100, 200, 0]);
    const last = block(2500, [300, 400, 500, 0, 0]);
    const bytes = Buffer.concat([first, last]);
    const sources = names.map(name => {
        const filePath = path.join(directory, name), metadataPath = filePath + '.yml';
        fs.writeFileSync(filePath, bytes);
        fs.writeFileSync(metadataPath, 'sds:\n  sample-frequency: 8\n  content:\n    - audio: {bit-depth: 16, channels: 1}\n');
        return { filePath, metadataPath, metadir, format: 'static-metadata' as const };
    });
    fs.writeFileSync(path.join(directory, 'sessions.tsv'), 'sds\tvoice\tprompt_order\tsilence_ms\n' +
        names.map(name => `${name}\tvoice\talpha beta\t125\n`).join(''));
    return { sources, metadir, bytes, first, last };
}
