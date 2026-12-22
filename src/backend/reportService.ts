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
import path from 'node:path';
import { createRequire } from 'node:module';
import { createFileSdsBackend } from './systemAnalyzer';
import { validateViewModules } from './viewModules';
import { readPresentation } from '../viewer/sdsPresentation';
import { discoverSdsRecordingGroup, type SdsFileBackendOptions } from './sdsSourceOptions';

export interface ReportOptions {
    recording: string;
    output: string;
    narrative?: string;
    streamIds?: string[];
    sourceReferences?: { file: string; line: number; excerpt: string }[];
    signal?: AbortSignal;
    state?: unknown;
    source?: Omit<SdsFileBackendOptions, 'live'>;
}

interface ReportWriter {
    writeHtml(destination: string, assets: string, capture: unknown, options: {
        narrative?: string; sourceReferences?: ReportOptions['sourceReferences']; signal?: AbortSignal;
        modules?: readonly string[];
        state?: unknown; viewerOptions: { title: string; profile: 'sds'; presentation?: ReturnType<typeof readPresentation> };
    }): Promise<void>;
    writeTables(destination: string, capture: unknown, options: {
        format: 'csv' | 'tsv'; signalIds?: string[]; start?: number; end?: number;
    }, signal?: AbortSignal): Promise<void>;
}

export async function writeSystemAnalyzerTable(extensionPath: string, output: string, capture: unknown,
    format: 'csv' | 'tsv', selection: unknown, signal?: AbortSignal): Promise<void> {
    if ((format !== 'csv' && format !== 'tsv') || !path.isAbsolute(output) || path.extname(output).toLowerCase() !== '.' + format) {
        throw new Error('Choose a table file with the selected export extension.');
    }
    if (!selection || typeof selection !== 'object') { throw new Error('Invalid table selection.'); }
    const ids = 'signalIds' in selection ? selection.signalIds : undefined;
    const start = 'start' in selection ? selection.start : undefined;
    const end = 'end' in selection ? selection.end : undefined;
    if ((ids !== undefined && (!Array.isArray(ids) || !ids.every(id => typeof id === 'string'))) ||
        (start !== undefined && (typeof start !== 'number' || !Number.isFinite(start))) ||
        (end !== undefined && (typeof end !== 'number' || !Number.isFinite(end))) ||
        (start !== undefined && end !== undefined && start > end)) { throw new Error('Invalid table selection.'); }
    const writer: ReportWriter = createRequire(__filename)(path.join(extensionPath, 'out/system-analyzer/backend/report-writer.js'));
    await writer.writeTables(output, capture, { format, ...(ids && { signalIds: ids }), ...(start !== undefined && { start }),
        ...(end !== undefined && { end }) }, signal);
}

// Only the viewer's portable selection belongs in the file. A host event may also
// carry connection details that must never be copied into an offline report.
function portableSelection(state: unknown) {
    if (!state || typeof state !== 'object') { return {}; }
    const keys = ['streamIds', 'visibleStreams', 'signalIds', 'visibleSignals', 'shownViews',
        'waveformRows', 'timelineLayers', 'timeSlotOverlays', 'start', 'end', 'cursor'];
    return Object.fromEntries(Object.entries(state).filter(([key]) => keys.includes(key)));
}

export async function writeSystemAnalyzerReport(extensionPath: string, output: string, capture: unknown,
    options: Pick<ReportOptions, 'narrative' | 'sourceReferences' | 'signal' | 'state'> & { modules?: readonly string[]; presentation?: ReturnType<typeof readPresentation> } = {}): Promise<string> {
    if (typeof output !== 'string' || !path.isAbsolute(output) || path.extname(output).toLowerCase() !== '.html') {
        throw new Error('A report output must be an absolute .html path.');
    }
    if (options.narrative !== undefined && (typeof options.narrative !== 'string' || Buffer.byteLength(options.narrative) > 1024 * 1024)) {
        throw new Error('Report narrative exceeds the 1 MiB text limit.');
    }
    if (options.sourceReferences !== undefined && (!Array.isArray(options.sourceReferences) || options.sourceReferences.length > 256 ||
        options.sourceReferences.some(reference => !reference || typeof reference.file !== 'string' || !reference.file ||
            !Number.isSafeInteger(reference.line) || reference.line < 1 || typeof reference.excerpt !== 'string') ||
        Buffer.byteLength(JSON.stringify(options.sourceReferences)) > 1024 * 1024)) {
        throw new Error('Report source references require file, positive line and excerpt, within 256 entries and 1 MiB.');
    }
    options.signal?.throwIfAborted();
    const modules = validateViewModules(options.modules || []);
    const directory = path.join(extensionPath, 'out/system-analyzer');
    const writer: ReportWriter = createRequire(__filename)(path.join(directory, 'backend/report-writer.js'));
    await writer.writeHtml(output, path.join(directory, 'assets'), capture, { ...options, state: portableSelection(options.state), modules,
        viewerOptions: { title: 'System Analyzer', profile: 'sds', ...(options.presentation && { presentation: options.presentation }) },
    });
    return output;
}

/** Local file-generation API: no model, network request or source-side writes. */
export function createReportService(extensionPath: string, getViewModules: () => readonly string[] = () => [],
    getSourceOptions: (recording: string) => SdsFileBackendOptions | undefined = () => undefined) {
    let closed = false;
    const active = new Map<ReturnType<typeof createFileSdsBackend>, AbortController>();
    return {
        async dispose(): Promise<void> {
            closed = true;
            await Promise.all([...active].map(async ([backend, abort]) => { abort.abort(); await backend.dispose(); }));
        },
        async createReport(options: ReportOptions): Promise<string> {
            if (!options || typeof options.recording !== 'string' || !path.isAbsolute(options.recording) ||
                path.extname(options.recording).toLowerCase() !== '.sds') {
                throw new Error('A report recording must be an absolute .sds path.');
            }
            if (closed) { throw new Error('The report service is closed.'); }
            if (active.size >= 4) { throw new Error('At most four reports may be generated concurrently.'); }
            options.signal?.throwIfAborted();
            const modules = validateViewModules(getViewModules());
            const abort = new AbortController();
            const signal = options.signal ? AbortSignal.any([abort.signal, options.signal]) : abort.signal;
            const resolved: SdsFileBackendOptions | undefined = options.source ?? getSourceOptions(options.recording);
            const { live: _live, ...sourceOptions } = resolved || {};
            const group = discoverSdsRecordingGroup(options.recording, sourceOptions.streamNames);
            const backend = createFileSdsBackend(extensionPath, options.recording, resolved ? sourceOptions : undefined, group);
            active.set(backend, abort);
            try {
                const binding = await backend.openView();
                const capture = await backend.call('exportCapture', options.streamIds === undefined ? {} : { streamIds: options.streamIds },
                    binding.token, { signal });
                const presentation = readPresentation(group.files);
                if (options.streamIds) {
                    for (const id of Object.keys(presentation.streams)) {
                        if (!options.streamIds.includes(id)) { delete presentation.streams[id]; }
                    }
                }
                return await writeSystemAnalyzerReport(extensionPath, options.output, capture, { ...options, signal, modules, presentation });
            } finally {
                try { await backend.dispose(); } finally { active.delete(backend); }
            }
        },
    };
}
