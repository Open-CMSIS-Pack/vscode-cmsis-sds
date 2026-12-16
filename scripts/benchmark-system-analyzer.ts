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
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
interface BenchmarkSource {
    viewport(trace: { signalId: string }, raster: { t0: number; dt: number; width: number; start: number; end: number },
        context: { signal: AbortSignal }): Promise<unknown>;
    dispose(): void | Promise<void>;
}
type OpenSource = (options: { filePath: string; metadataPath: string; format: 'live-numeric' },
    context: { signal: AbortSignal; notify(): Promise<void> }) => BenchmarkSource | Promise<BenchmarkSource>;

// Reproducible adapter measurements, not a substitute for platform acceptance thresholds.
async function main() {
    const directory = await mkdtemp(path.join(tmpdir(), 'sds-benchmark-'));
    const filePath = path.join(directory, 'recording.sds');
    const metadataPath = path.join(directory, 'recording.sds.yml');
    const blockBytes = 32768;
    const blocks = 128;
    const bytes = Buffer.alloc(blockBytes * blocks);
    for (let block = 0; block < blocks; block++) {
        bytes.writeUInt32LE(block * 1000, block * blockBytes);
        bytes.writeUInt32LE(blockBytes - 8, block * blockBytes + 4);
        for (let offset = 8; offset < blockBytes; offset += 2) {
            bytes.writeInt16LE((offset % 2048) - 1024, block * blockBytes + offset);
        }
    }
    const require = createRequire(import.meta.url);
    const adapter = require(path.resolve('out/system-analyzer/backend/sds-source.js')) as { openSource: OpenSource };
    const controller = new AbortController();
    let source: BenchmarkSource | undefined;
    try {
        await writeFile(filePath, bytes);
        await writeFile(metadataPath, 'sds:\n  tick-frequency: 1000\n  sample-frequency: 32760\n  content:\n    - value: sample\n      type: int16_t\n');
        const before = process.memoryUsage();
        const opened = performance.now();
        source = await adapter.openSource({ filePath, metadataPath, format: 'live-numeric' }, {
            signal: controller.signal, notify: async () => {},
        });
        const openMs = performance.now() - opened;
        const durations: number[] = [];
        let peakRss = process.memoryUsage().rss;
        let peakHeap = process.memoryUsage().heapUsed;
        let responseBytes = 0;
        // Cross 20 refresh intervals to include repeated full-prefix verification costs.
        for (let iteration = 0; iteration < 20; iteration++) {
            const start = performance.now();
            const result = await source.viewport({ signalId: 'content:sample' },
                { t0: 0, dt: 0.1 / 1024, width: 1024, start: 0, end: 0.1 }, { signal: controller.signal });
            durations.push(performance.now() - start);
            responseBytes = Math.max(responseBytes, Buffer.byteLength(JSON.stringify(result)));
            const memory = process.memoryUsage();
            peakRss = Math.max(peakRss, memory.rss);
            peakHeap = Math.max(peakHeap, memory.heapUsed);
            await delay(275);
        }
        durations.sort((a, b) => a - b);
        console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch,
            fixtureBytes: bytes.length, blocks, observations: blocks * (blockBytes - 8) / 2, viewportSeconds: 0.1,
            cssWidth: 1024, iterations: durations.length, openMs, viewportMedianMs: durations[10], viewportMaxMs: durations[19],
            maxAdapterJsonBytes: responseBytes, peakRssBytes: peakRss, peakRssGrowthBytes: peakRss - before.rss,
            peakHeapBytes: peakHeap, peakHeapGrowthBytes: peakHeap - before.heapUsed,
        }, null, 2));
    } finally {
        controller.abort();
        await source?.dispose();
        await rm(directory, { recursive: true, force: true });
    }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
