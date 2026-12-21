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
import { openSource } from '../../src/backend/sdsSource';
import { resolveSdsRecordingSourceOptions } from '../../src/backend/sdsSourceOptions';
import { createSpeechFixture, speechIntervals } from '../speechFixture';

const require = createRequire(import.meta.url);
const { RecordingSnapshot } = require('../../src/backend/report-runtime/examples/backends/viewer-backend/recording.js');
const context = () => ({ signal: new AbortController().signal, notify: async () => {} });
const cleanup: Array<() => void | Promise<void>> = [];
function fixture(names?: string[]) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-speech-integration-'));
    cleanup.push(() => fs.rmSync(directory, { recursive: true, force: true }));
    return { directory, ...createSpeechFixture(directory, names) };
}
afterEach(async () => { for (const dispose of cleanup.splice(0).reverse()) { await dispose(); } });

const raster = { t0: 2, start: 2, end: 3.125, dt: 0.125, width: 9 };
const expected = { items: [{ x: 1, x2: 3, text: 'alpha' }, { x: 4, x2: 7, text: 'beta' }] };

describe('timed speech labels through SDS sources and portable captures', () => {
    it('publishes exact intervals in the Info lane and preserves gaps and left overlap offline', async () => {
        const { sources, bytes } = fixture();
        const source = await openSource(sources[0], context()); cleanup.push(() => source.dispose());
        const catalogue = source.catalogue();
        const labels = catalogue.signals.find(signal => signal.infoOnly)!;
        expect(labels).toMatchObject({ graphType: 3, infoOnly: true, streamId: 'sds' });
        expect(labels).not.toHaveProperty('analysis');
        expect(catalogue.rangeScopes[0].infoLane?.signalIds).toEqual([labels.id]);
        expect(catalogue.streams[0].fields.some(field => field.signalId === labels.id)).toBe(false);
        const capture = JSON.parse(JSON.stringify(await source.exportCapture({}, context())));
        expect(capture.streams[0].signals.find((signal: { id: string }) => signal.id === labels.id).samples).toEqual(speechIntervals);
        const offline = new RecordingSnapshot(capture);
        const { tableRows } = require('../../src/backend/report-runtime/examples/integrations/viewer-report/table.js');
        const { evidence } = require('../../src/backend/report-runtime/examples/integrations/viewer-report/index.js');
        expect([...tableRows(capture).lines]).toHaveLength(9);
        expect([...tableRows(capture, { signalIds: [labels.id] }).lines]).toEqual([]);
        expect(evidence(capture).evidence.map((row: { signalId: string }) => row.signalId)).toEqual(['audio:0']);
        expect(await offline.exportCsv({ signalIds: [labels.id] })).not.toContain('Spoken words');
        expect(offline.statistics({ signalId: labels.id })).toBeNull();
        const trace = { signalId: labels.id, graphType: 3 };
        expect(await source.viewport(trace, raster, context())).toEqual(expected);
        expect(await offline.viewport(trace, raster, context())).toEqual(expected);
        for (const view of [
            { t0: 2.25, start: 2.25, end: 2.375, dt: 0.03125, width: 4 },
            { t0: 2.375, start: 2.375, end: 2.5, dt: 0.03125, width: 4 },
        ]) {
            const result = await source.viewport(trace, view, context());
            expect(result).toEqual(view.start === 2.25 ? { items: [{ x: 0, x2: 4, text: 'alpha' }] } : { items: [] });
            expect(await offline.viewport(trace, view, context())).toEqual(result);
        }
        expect(fs.readFileSync(sources[0].filePath)).toEqual(bytes);
    });

    it('remaps annotations and Info-lane bindings per recording-set member and retains focused labels', async () => {
        const { sources, directory, metadir } = fixture(['mic.session.0.sds', 'ear.session.0.p.sds']);
        const options = resolveSdsRecordingSourceOptions(sources[0].filePath, { metadir, metadataPath: sources[0].metadataPath, streamNames: new Set(['mic', 'ear']) });
        expect(options).toMatchObject({ format: 'recording-set', sources: [{ metadir }, { metadir }] });
        // Explicit metadata for both members avoids dependence on their label-based naming convention.
        const source = await openSource({ format: 'recording-set', identity: directory, sources }, context());
        cleanup.push(() => source.dispose());
        const catalogue = source.catalogue(), labels = catalogue.signals.filter(signal => signal.infoOnly);
        expect(labels).toHaveLength(2); expect(new Set(labels.map(signal => signal.id)).size).toBe(2);
        const capture = JSON.parse(JSON.stringify(await source.exportCapture({}, context())));
        const offline = new RecordingSnapshot(capture);
        for (const label of labels) {
            const scope = catalogue.rangeScopes.find(scope => scope.streamId === label.streamId)!;
            expect(scope.infoLane?.signalIds).toEqual([label.id]);
            const trace = { signalId: label.id, graphType: 3 };
            expect(await source.viewport(trace, raster, context())).toEqual(expected);
            expect(await offline.viewport(trace, raster, context())).toEqual(expected);
            const audio = catalogue.signals.find(signal => signal.streamId === label.streamId && signal.graphType === 1)!;
            for (const module of ['viewer-rpc/protocol.js', 'report-runtime/examples/backends/viewer-backend/protocol.js']) {
                const { catalogueForSelection } = require('../../src/backend/' + module);
                const selected = catalogueForSelection(catalogue, [audio.id]);
                expect(selected.signals.map((signal: { id: string }) => signal.id).sort()).toEqual([audio.id, label.id].sort());
                expect(selected.rangeScopes[0].infoLane.signalIds).toEqual([label.id]);
            }
        }
    });

    it('loads labels for a live capture only once all prompted frames arrive', async () => {
        const { sources, first, last } = fixture();
        fs.writeFileSync(sources[0].filePath, first);
        const notifications: string[] = [];
        const source = await openSource({ ...sources[0], format: 'live-metadata' }, {
            ...context(), notify: async event => { notifications.push(event); },
        });
        cleanup.push(() => source.dispose());
        expect(source.catalogue().signals.filter(signal => signal.infoOnly)).toEqual([]);
        fs.appendFileSync(sources[0].filePath, last);
        await vi.waitFor(() => expect(source.catalogue().signals.filter(signal => signal.infoOnly)).toHaveLength(1), { timeout: 3000 });
        expect(notifications).toContain('catalogue');
        const label = source.catalogue().signals.find(signal => signal.infoOnly)!;
        expect(await source.viewport({ signalId: label.id }, raster, context())).toEqual(expected);
        const capture = JSON.parse(JSON.stringify(await source.exportCapture({}, context())));
        expect(capture.streams[0].signals.find((signal: { id: string }) => signal.id === label.id).samples).toEqual(speechIntervals);
    });

    it.each(['duplicate manifest row', 'unsafe voice', 'fractional pause', 'wrong WAV rate', 'truncated WAV', 'recording gap'])(
        'omits labels for %s without breaking audio', async invalid => {
            const { sources, directory, bytes, metadir } = fixture();
            const manifest = path.join(directory, 'sessions.tsv');
            const clip = path.join(metadir, 'tts-model-vocab', 'voice', 'alpha', 'voice_nohash_0.wav');
            if (invalid === 'duplicate manifest row') fs.appendFileSync(manifest, fs.readFileSync(manifest, 'utf8').split('\n')[1] + '\n');
            if (invalid === 'unsafe voice') fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('\tvoice\talpha', '\t../voice\talpha'));
            if (invalid === 'fractional pause') fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('\t125\n', '\t1\n'));
            if (invalid === 'wrong WAV rate') { const data = fs.readFileSync(clip); data.writeUInt32LE(16, 24); fs.writeFileSync(clip, data); }
            if (invalid === 'truncated WAV') fs.writeFileSync(clip, fs.readFileSync(clip).subarray(0, 47));
            if (invalid === 'recording gap') { const data = Buffer.from(bytes); data.writeUInt32LE(2501, 16); fs.writeFileSync(sources[0].filePath, data); }
            const source = await openSource(sources[0], context()); cleanup.push(() => source.dispose());
            expect(source.catalogue().signals.filter(signal => signal.infoOnly)).toEqual([]);
            expect(source.cursor({ signalId: 'audio:0', time: 2.125 })).toMatchObject({ time: 2.125 });
        });

    it('honors cancellation before optional fixture loading', async () => {
        const { sources } = fixture();
        const abort = new AbortController(); abort.abort();
        await expect(openSource(sources[0], { signal: abort.signal, notify: async () => {} })).rejects.toMatchObject({ name: 'AbortError' });
    });

    it.each(['missing manifest', 'wrong recording', 'nonzero padding'])('keeps ordinary audio usable with %s', async invalid => {
        const { sources, directory, bytes } = fixture();
        if (invalid === 'missing manifest') fs.unlinkSync(path.join(directory, 'sessions.tsv'));
        if (invalid === 'wrong recording') fs.writeFileSync(path.join(directory, 'sessions.tsv'), 'sds\tvoice\tprompt_order\tsilence_ms\nother.sds\tvoice\talpha beta\t125\n');
        if (invalid === 'nonzero padding') { const changed = Buffer.from(bytes); changed.writeInt16LE(1, changed.length - 2); fs.writeFileSync(sources[0].filePath, changed); }
        const source = await openSource(sources[0], context()); cleanup.push(() => source.dispose());
        expect(source.catalogue().signals.filter(signal => signal.infoOnly)).toEqual([]);
        expect(source.cursor({ signalId: 'audio:0', time: 2.125 })).toMatchObject({ time: 2.125 });
    });
});
