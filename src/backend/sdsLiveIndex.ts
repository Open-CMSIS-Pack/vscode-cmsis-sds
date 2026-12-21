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
import fs from 'node:fs/promises';
import { scanSdsRecordIndex } from '../sds/parser';

const maxLiveBytes = 4 * 1024 * 1024;

export interface LiveSdsIndex {
    records: ReturnType<typeof scanSdsRecordIndex>['records'];
    next: ReturnType<typeof scanSdsRecordIndex>['next'];
    identity: string;
    prefix: string;
    pending: string | undefined;
    pendingTimeslot?: number;
}

function digest(bytes: Buffer, length: number) {
    return createHash('sha256').update(bytes.subarray(0, length)).digest('hex');
}

export async function readLiveSdsIndex(filePath: string, signal: AbortSignal, prior?: LiveSdsIndex): Promise<LiveSdsIndex & { bytes: Buffer; reset: boolean }> {
    for (let attempt = 0; attempt < 3; ++attempt) {
        signal.throwIfAborted();
        const file = await fs.open(filePath, 'r');
        try {
            const before = await file.stat({ bigint: true });
            if (!before.isFile()) { throw new Error('Expected a regular SDS file.'); }
            if (before.size > maxLiveBytes) { throw new Error('Live SDS file exceeds the 4 MiB verification limit.'); }
            const bytes = Buffer.alloc(Number(before.size));
            let offset = 0;
            while (offset < bytes.length) {
                signal.throwIfAborted();
                const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
                if (!bytesRead) { break; }
                offset += bytesRead;
            }
            const after = await file.stat({ bigint: true });
            const named = await fs.stat(filePath, { bigint: true });
            signal.throwIfAborted();
            if (offset !== bytes.length || before.size !== after.size || before.mtimeNs !== after.mtimeNs ||
                before.ctimeNs !== after.ctimeNs || after.dev !== named.dev || after.ino !== named.ino ||
                after.size !== named.size || after.mtimeNs !== named.mtimeNs || after.ctimeNs !== named.ctimeNs) { continue; }

            const identity = `${before.dev}:${before.ino}:${before.birthtimeNs}`;
            const retained = prior && prior.identity === identity && bytes.length >= prior.next.offset &&
                digest(bytes, prior.next.offset) === prior.prefix ? prior : undefined;
            const { records, next, pendingTail } = scanSdsRecordIndex(bytes, retained?.next);
            const pending = pendingTail && `Waiting for SDS ${pendingTail.kind} at byte ${next.offset} ` +
                `(${pendingTail.available} of ${pendingTail.required} bytes available).`;
            return {
                bytes,
                reset: prior !== undefined && retained === undefined,
                records: retained ? (records.length ? retained.records.concat(records) : retained.records) : records,
                next,
                identity,
                prefix: retained && next.offset === retained.next.offset ? retained.prefix : digest(bytes, next.offset),
                pending,
                ...(pendingTail?.kind === 'payload' ? { pendingTimeslot: bytes.readUInt32LE(next.offset) } : {}),
            };
        } finally {
            await file.close();
        }
    }
    throw new Error('SDS file changed during verification; retrying on the next poll.');
}
