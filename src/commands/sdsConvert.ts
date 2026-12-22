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

import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { indexSdsRecords, sdsFrameTimestamp } from '../sds/parser';
import { sdsFrameSize, type SdsMetadata } from '../sds/types';
import * as os from 'os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { parse, stringify } from 'yaml';
import { writeSystemAnalyzerTable } from '../backend/reportService';
import { streamFiles } from '../viewer/sdsPresentation';

// A task starting successfully does not imply that the process succeeded.
async function runConverter(extension: string, input: string, metadata: string, csv: string, signal?: AbortSignal) {
    const binary = path.join(extension, 'tools', os.platform() === 'win32' ? 'sds-convert.exe' : 'sds-convert');
    try {
        await fs.access(binary, fs.constants.X_OK);
    } catch {
        throw new Error(`Bundled SDS Convert executable unavailable: ${binary}. Reinstall the CMSIS SDS extension.`);
    }

    const task = new vscode.Task({ type: 'sds-convert' }, vscode.TaskScope.Global, 'SDS Convert', 'SDS',
        new vscode.ProcessExecution(binary, ['csv', '-i', input, '-y', metadata, '-o', csv]), []);
    task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.New, echo: true };
    signal?.throwIfAborted();
    const execution = vscode.tasks.executeTask(task);
    const subscriptions: vscode.Disposable[] = [];
    const cancel = () => { void execution.then(running => running.terminate(), () => undefined); };
    try {
        const code = await new Promise<number | undefined>((resolve, reject) => {
            // Listen immediately, including for processes that exit before executeTask resolves.
            const ended = (event: vscode.TaskEndEvent, exitCode?: number) => {
                void execution.then(running => {
                    if (running === event.execution) { resolve(exitCode); }
                }, reject);
            };
            subscriptions.push(vscode.tasks.onDidEndTaskProcess(event => ended(event, event.exitCode)),
                vscode.tasks.onDidEndTask(event => ended(event)));
            void execution.then(undefined, reject);
            signal?.addEventListener('abort', cancel, { once: true });
        });
        signal?.throwIfAborted();
        if (code === undefined) { throw new Error('sds-convert was cancelled or could not start.'); }
        if (code !== 0) { throw new Error(`sds-convert exited with code ${code}. See the SDS Convert terminal.`); }
    } finally {
        signal?.removeEventListener('abort', cancel);
        subscriptions.forEach(listener => listener.dispose());
    }
    const result = await fs.stat(csv).catch(() => undefined);
    if (!result?.isFile() || !result.size) { throw new Error('sds-convert produced no CSV output.'); }
}

// Use a fresh directory on the destination filesystem. Never let a failed task overwrite a user's file.
async function convert(extension: string, input: string, output: string, metadata: { file: string } | { text: string },
    consume: (csv: string, layout: SdsMetadata['sds']) => Promise<void>, signal?: AbortSignal) {
    const directory = await fs.mkdtemp(path.join(path.dirname(output), '.sds-convert-'));
    try {
        const csv = path.join(directory, 'result.csv');
        const text = 'file' in metadata ? await fs.readFile(metadata.file, 'utf8') : metadata.text;
        const doc = parse(text, { maxAliasCount: 0 });
        if (!doc?.sds) { throw new Error('Missing SDS metadata for sds-convert.'); }
        // Some recordings omit the name required by the CLI. Never edit the original YAML.
        let yaml: string;
        if ('file' in metadata && doc.sds.name) {
            yaml = metadata.file;
        } else {
            yaml = path.join(directory, 'stream.sds.yml');
            doc.sds.name ??= path.basename(input);
            await fs.writeFile(yaml, stringify(doc));
        }
        await runConverter(extension, input, yaml, csv, signal);
        signal?.throwIfAborted();
        await consume(csv, doc.sds);
    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
}

// A single block has no next tick for the converter to interpolate against.
// Use the declared sample clock for the first column and leave all converted fields intact.
async function* timedRows(csv: string, input: string, layout: SdsMetadata['sds']) {
    const rate = layout['sample-frequency'];
    const ticks = layout['tick-frequency'] ?? 1000;
    const size = sdsFrameSize(layout.content);
    if (!(rate > 0 && ticks > 0 && size > 0)) { throw new Error('Invalid SDS sample layout.'); }
    const blocks = indexSdsRecords(input, { strict: true }).filter(block => block.dataSize);
    const lines = createInterface({ input: createReadStream(csv), crlfDelay: Infinity });
    let header = true, block = 0, frame = 0, chunk = '';
    for await (const line of lines) {
        if (header) {
            if (!line.startsWith('timeslot,')) { throw new Error('Unexpected sds-convert CSV header.'); }
            header = false;
            yield line + '\r\n';
            continue;
        }
        const values = line.slice(line.indexOf(','));
        if (/^,+$/.test(values)) { continue; } // Gap rows do not contain samples.
        const record = blocks[block];
        if (!record || record.dataSize % size || !values.startsWith(',')) {
            throw new Error('sds-convert CSV does not match the recording.');
        }
        const time = sdsFrameTimestamp(record.timestamp, ticks, frame / rate) / ticks;
        chunk += time + values + '\r\n';
        if (++frame === record.dataSize / size) { block++; frame = 0; }
        if (chunk.length >= 65536) { yield chunk; chunk = ''; }
    }
    if (block !== blocks.length) { throw new Error('Incomplete sds-convert CSV.'); }
    if (chunk) { yield chunk; }
}

export async function exportSdsCsv(extension: string, input: string, metadata: string, output: string) {
    if (path.extname(output).toLowerCase() !== '.csv') { throw new Error('Choose a CSV file.'); }
    await convert(extension, input, output, { file: metadata }, async (csv, layout) => {
        if (layout['sample-frequency'] === undefined) { return fs.rename(csv, output); }
        const timed = path.join(path.dirname(csv), 'timed.csv');
        await fs.writeFile(timed, timedRows(csv, input, layout));
        await fs.rename(timed, output);
    });
}

interface Measurement {
    id: string; fieldName: string; infoOnly?: boolean; samples: { time: number }[];
}
interface Stream {
    id: string; label: string; sdsMetadata?: string; signals: Measurement[];
}

// The converter writes a timeslot column followed by numeric fields. CSV column names can be quoted.
function convertedSignals(csv: string, signals: Measurement[]) {
    const [header, ...rows] = csv.trimEnd().split(/\r?\n/);
    const columns = Array.from((header + ',').matchAll(/(?:"((?:[^"]|"")*)"|([^",]*)),/g),
        match => (match[1] ?? match[2]).replaceAll('""', '"'));
    if (columns.shift() !== 'timeslot') { throw new Error('Unexpected sds-convert CSV header.'); }
    const positions = new Map(columns.map((name, index) => [name, index]));
    if (positions.size !== columns.length) { throw new Error('Ambiguous sds-convert CSV columns.'); }
    const values = signals.map(() => [] as number[]);
    const indices = signals.map(field => {
        const index = positions.get(field.fieldName);
        if (index !== undefined) { return [index]; }
        // Without a sample rate the converter puts repeated records in numbered columns.
        const numbered = [];
        for (let n = 0; n < columns.length; ++n) {
            const column = positions.get(field.fieldName + '_' + n);
            if (column === undefined) { break; }
            numbered.push(column);
        }
        if (!numbered.length) { throw new Error(`sds-convert did not return ${field.fieldName}.`); }
        return numbered;
    });
    for (const row of rows) {
        const cells = row.split(',');
        if (cells.length !== columns.length + 1) { throw new Error('Incomplete sds-convert CSV row.'); }
        indices.forEach((indexes, i) => {
            for (const index of indexes) {
                const cell = cells[index + 1];
                if (!cell) { continue; } // Missing samples in gaps.
                const value = Number(cell);
                if (!Number.isFinite(value)) { throw new Error('Invalid sds-convert measurement.'); }
                values[i].push(value);
            }
        });
    }
    // Preserve the viewer's sample times. The tool interpolates block times differently.
    return signals.map((field, i) => {
        if (field.samples.length !== values[i].length) {
            throw new Error(`sds-convert sample count differs for ${field.fieldName}.`);
        }
        return { ...field, samples: field.samples.map(({ time }, j) => ({ time, value: values[i][j] })) };
    });
}

export async function exportSdsTable(extension: string, output: string, capture: unknown,
    format: 'csv' | 'tsv', selection: object, files: readonly string[], signal: AbortSignal) {
    const sources = streamFiles(files);
    const ids = 'signalIds' in selection ? selection.signalIds : undefined;
    if (ids !== undefined && (!Array.isArray(ids) || !ids.every(id => typeof id === 'string'))) {
        throw new Error('Invalid table selection.');
    }
    const selected = ids && new Set(ids);
    const data = capture as { streams: Stream[] };
    const streams: Stream[] = [];
    for (const stream of data.streams) {
        const fields = stream.signals.filter(field => !field.infoOnly && (!selected || selected.has(field.id)));
        if (!fields.length) { continue; }
        const input = sources.get(stream.id);
        if (!input || !stream.sdsMetadata) { throw new Error(`Missing recording or metadata for ${stream.label}.`); }
        await convert(extension, input, output, { text: stream.sdsMetadata }, async csv => {
            const signals = convertedSignals(await fs.readFile(csv, 'utf8'), fields);
            streams.push({ ...stream, signals });
        }, signal);
    }
    if (!streams.length) { throw new Error('Select a numeric signal to export.'); }
    await writeSystemAnalyzerTable(extension, output, { ...data, streams }, format, selection, signal);
}
