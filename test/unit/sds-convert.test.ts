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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { exportSdsCsv, exportSdsTable } from '../../src/commands/sdsConvert';
import { writeSystemAnalyzerTable } from '../../src/backend/reportService';

vi.mock('../../src/backend/reportService', () => ({ writeSystemAnalyzerTable: vi.fn() }));
vi.mock('vscode', () => ({
    Task: class {
        constructor(public definition: unknown, public scope: number, public name: string,
            public source: string, public execution: unknown) { }
    },
    ProcessExecution: class {
        constructor(public process: string, public args: string[]) { }
    },
    TaskScope: { Global: 1 }, TaskRevealKind: { Always: 1 }, TaskPanelKind: { New: 3 },
    tasks: { executeTask: vi.fn(), onDidEndTaskProcess: vi.fn(), onDidEndTask: vi.fn() },
}));

describe('SDS Convert terminal task', () => {
    let root: string, input: string, metadata: string, output: string, binary: string;
    let end: (event: vscode.TaskProcessEndEvent) => void;
    let taskEnd: (event: vscode.TaskEndEvent) => void;
    const dispose = vi.fn();
    const execution = { terminate: vi.fn() } as unknown as vscode.TaskExecution;
    const finish = (exitCode: number | undefined) => end({ execution, exitCode });
    const resultPath = () => {
        const task = vi.mocked(vscode.tasks.executeTask).mock.calls[0][0];
        return (task.execution as vscode.ProcessExecution).args.at(-1)!;
    };

    beforeEach(() => {
        vi.clearAllMocks();
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'SDS export '));
        binary = path.join(root, 'tools', process.platform === 'win32' ? 'sds-convert.exe' : 'sds-convert');
        input = path.join(root, 'probe & sensor.1.sds');
        metadata = path.join(root, 'sensor data.yml');
        output = path.join(root, 'output.csv');
        fs.mkdirSync(path.dirname(binary));
        fs.writeFileSync(binary, '', { mode: 0o755 });
        fs.writeFileSync(output, 'original');
        fs.writeFileSync(input, Buffer.from([0, 0, 0, 0, 2, 0, 0, 0, 21, 22]));
        fs.writeFileSync(metadata, 'sds: {name: sensor, content: [{value: reading, type: uint8_t}]}');
        vi.mocked(vscode.tasks.onDidEndTaskProcess).mockImplementation(listener => { end = listener; return { dispose }; });
        vi.mocked(vscode.tasks.onDidEndTask).mockImplementation(listener => { taskEnd = listener; return { dispose }; });
        vi.mocked(vscode.tasks.executeTask).mockResolvedValue(execution);
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it('launches a new visible process task, ignores unrelated exits and commits only after successful completion', async () => {
        const done = exportSdsCsv(root, input, metadata, output);
        await vi.waitFor(() => expect(vscode.tasks.executeTask).toHaveBeenCalledOnce());
        const csv = resultPath();
        expect(csv).not.toBe(output);
        expect(vscode.tasks.executeTask).toHaveBeenCalledWith(expect.objectContaining({
            name: 'SDS Convert', scope: vscode.TaskScope.Global, source: 'SDS',
            execution: { process: binary, args: ['csv', '-i', input, '-y', metadata, '-o', csv] },
            presentationOptions: { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.New, echo: true },
        }));
        fs.writeFileSync(csv, 'timeslot,value\r\n0,1\r\n');
        end({ execution: {} as vscode.TaskExecution, exitCode: 1 });
        expect(fs.readFileSync(output, 'utf8')).toBe('original');
        finish(0);
        await done;
        expect(fs.readFileSync(output, 'utf8')).toBe('timeslot,value\r\n0,1\r\n');
        expect(fs.existsSync(path.dirname(csv))).toBe(false);
        expect(dispose).toHaveBeenCalledTimes(2);
    });

    it('keeps converted values but corrects the repeated timestamp of a single sampled block', async () => {
        fs.writeFileSync(metadata, 'sds: {sample-frequency: 2, content: [{value: reading, type: uint8_t}]}');
        const done = exportSdsCsv(root, input, metadata, output);
        await vi.waitFor(() => expect(vscode.tasks.executeTask).toHaveBeenCalledOnce());
        fs.writeFileSync(resultPath(), 'timeslot,reading\n0,42\n0,44\n');
        finish(0);
        await done;
        expect(fs.readFileSync(output, 'utf8')).toBe('timeslot,reading\r\n0,42\r\n0.5,44\r\n');
        expect(fs.readFileSync(metadata, 'utf8')).not.toContain('name:');
    });

    it.each(['exit', 'cancel', 'no process', 'missing output', 'startup', 'missing executable'])('protects the destination on %s', async failure => {
        if (failure === 'missing executable') { fs.unlinkSync(binary); }
        if (failure === 'startup') { vi.mocked(vscode.tasks.executeTask).mockRejectedValueOnce(new Error('startup')); }
        const done = expect(exportSdsCsv(root, input, metadata, output)).rejects.toThrow(/sds.convert|startup/i);
        if (failure !== 'missing executable' && failure !== 'startup') {
            await vi.waitFor(() => expect(vscode.tasks.executeTask).toHaveBeenCalledOnce());
            if (failure !== 'missing output') { fs.writeFileSync(resultPath(), 'partial'); }
            if (failure === 'no process') { taskEnd({ execution }); }
            else { finish(failure === 'cancel' ? undefined : failure === 'exit' ? 4 : 0); }
        }
        await done;
        expect(fs.readFileSync(output, 'utf8')).toBe('original');
        expect(fs.readdirSync(root).filter(name => name.startsWith('.sds-convert-'))).toEqual([]);
        expect(writeSystemAnalyzerTable).not.toHaveBeenCalled();
    });

    const capture = { streams: [{ id: 'sds', label: 'gyro', sdsMetadata: 'sds: {content: [{value: reading, type: uint8_t}]}',
        signals: [{ id: 'gyro', fieldName: 'reading', samples: [{ time: 0, value: -1 }, { time: 0.5, value: -2 }] },
            { id: 'other', fieldName: 'other', samples: [] }] }] };
    const selection = { start: 0, end: 0.5, signalIds: ['gyro'] };

    it.each(['csv', 'tsv'] as const)('takes %s values from the converter and sample times from the Data View', async format => {
        const signal = new AbortController().signal;
        const dest = path.join(root, 'table.' + format);
        const done = exportSdsTable(root, dest, capture, format, selection, [input], signal);
        await vi.waitFor(() => expect(vscode.tasks.executeTask).toHaveBeenCalledOnce());
        fs.writeFileSync(resultPath(), 'timeslot,"a,b",reading\r\n0,1,21\r\n0,2,22\r\n');
        finish(0);
        await done;
        expect(writeSystemAnalyzerTable).toHaveBeenCalledWith(root, dest, {
            streams: [{ ...capture.streams[0], signals: [{ id: 'gyro', fieldName: 'reading', samples: [
                { time: 0, value: 21 }, { time: 0.5, value: 22 },
            ] }] }],
        }, format, selection, signal);
    });

    it('matches repeated content columns in record order and skips empty gap samples', async () => {
        const done = exportSdsTable(root, output, capture, 'csv', selection, [input], new AbortController().signal);
        await vi.waitFor(() => expect(vscode.tasks.executeTask).toHaveBeenCalledOnce());
        fs.writeFileSync(resultPath(), 'timeslot,reading_0,reading_1\n0,21,22\n1,,\n');
        finish(0);
        await done;
        const table = vi.mocked(writeSystemAnalyzerTable).mock.calls[0][2] as typeof capture;
        expect(table.streams[0].signals[0].samples).toEqual([{ time: 0, value: 21 }, { time: 0.5, value: 22 }]);
    });

    it.each(['timeslot,reading\n0,1', 'timeslot,reading\n0,invalid', 'timeslot,other\n0,21',
        'timeslot,reading,reading\n0,21,22'])('rejects inconsistent converter data without using the captured values (%s)', async csv => {
        const done = exportSdsTable(root, output, capture, 'csv', selection, [input], new AbortController().signal);
        await vi.waitFor(() => expect(vscode.tasks.executeTask).toHaveBeenCalledOnce());
        fs.writeFileSync(resultPath(), csv);
        finish(0);
        await expect(done).rejects.toThrow(/sds-convert/);
        expect(writeSystemAnalyzerTable).not.toHaveBeenCalled();
        expect(fs.readFileSync(output, 'utf8')).toBe('original');
    });

    it('terminates the running converter if its Data View closes', async () => {
        const lifetime = new AbortController();
        const done = exportSdsTable(root, output, capture, 'csv', selection, [input], lifetime.signal);
        await vi.waitFor(() => expect(vscode.tasks.executeTask).toHaveBeenCalledOnce());
        lifetime.abort();
        await vi.waitFor(() => expect(execution.terminate).toHaveBeenCalledOnce());
        finish(undefined);
        await expect(done).rejects.toThrow(/abort/i);
        expect(writeSystemAnalyzerTable).not.toHaveBeenCalled();
        expect(fs.existsSync(resultPath())).toBe(false);
    });
});
