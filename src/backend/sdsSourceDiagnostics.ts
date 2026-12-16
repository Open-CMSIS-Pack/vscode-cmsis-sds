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
export interface SdsSourceDiagnostic {
    level: 'error' | 'warn' | 'info';
    sourceId: string;
    streamId: string;
    message: string;
    file?: string;
    byteOffset?: number;
    timeslot?: number;
    guidance?: string;
}

export interface SdsDiagnosticBackend {
    getCatalogue(token: string): Promise<unknown>;
    on(event: 'notification', listener: (event: unknown) => void): unknown;
    off(event: 'notification', listener: (event: unknown) => void): unknown;
}

function object(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** Observe supported catalogue diagnostics without adding a UI protocol or retaining credentials in diagnostics. */
export function observeSdsDiagnostics(backend: SdsDiagnosticBackend, token: string, listener: (diagnostic: SdsSourceDiagnostic) => void) {
    let active = true;
    let pending = false;
    let loading = false;
    let readFailure = false;
    let sourceId = 'unknown';
    let previous = new Map<string, SdsSourceDiagnostic[]>();

    function report(diagnostic: SdsSourceDiagnostic) {
        // The registration token is an authentication secret, even if an input label happens to contain it.
        const redact = (value: string) => token ? value.replaceAll(token, '[redacted]') : value;
        let message = diagnostic.message;
        if (diagnostic.file && !message.includes(diagnostic.file)) { message += ` File: ${diagnostic.file}.`; }
        if (diagnostic.byteOffset !== undefined && !message.includes(`byte ${diagnostic.byteOffset}`)) { message += ` Byte offset: ${diagnostic.byteOffset}.`; }
        if (diagnostic.timeslot !== undefined) { message += ` Timeslot: ${diagnostic.timeslot}.`; }
        if (diagnostic.guidance && !message.includes(diagnostic.guidance)) { message += ` ${diagnostic.guidance}`; }
        listener({ ...diagnostic, message: redact(message), sourceId: redact(diagnostic.sourceId), streamId: redact(diagnostic.streamId),
            ...(diagnostic.file ? { file: redact(diagnostic.file) } : {}), ...(diagnostic.guidance ? { guidance: redact(diagnostic.guidance) } : {}) });
    }

    function publish(value: unknown) {
        const catalogue = object(value);
        if (!catalogue || typeof catalogue.sourceId !== 'string' || !Array.isArray(catalogue.streams)) {
            throw new Error('Invalid SDS diagnostic catalogue.');
        }
        sourceId = catalogue.sourceId;
        const current = new Map<string, SdsSourceDiagnostic[]>();
        for (const value of catalogue.streams) {
            const stream = object(value);
            if (!stream || typeof stream.id !== 'string') { continue; }
            const diagnostics: SdsSourceDiagnostic[] = [];
            for (const value of Array.isArray(stream.diagnostics) ? stream.diagnostics : []) {
                const entry = object(value);
                const message = typeof value === 'string' ? value : entry?.message;
                if (typeof message !== 'string' || !message) { continue; }
                const level = entry?.severity === 'warning' ? 'warn' : entry?.severity === 'info' ? 'info' :
                    entry?.severity === 'error' || stream.status === 'error' ? 'error' : undefined;
                if (!level) { continue; } // Legacy status-free strings have no authoritative severity.
                const number = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
                diagnostics.push({ level, sourceId, streamId: stream.id, message,
                    ...(typeof entry?.file === 'string' ? { file: entry.file } : {}),
                    ...(number(entry?.byteOffset) ? { byteOffset: entry!.byteOffset as number } : {}),
                    ...(number(entry?.timeslot) ? { timeslot: entry!.timeslot as number } : {}),
                    ...(typeof entry?.guidance === 'string' ? { guidance: entry.guidance } : {}) });
            }
            if (stream.status === 'error' && !diagnostics.some(entry => entry.level === 'error')) {
                diagnostics.unshift({ level: 'error', sourceId, streamId: stream.id,
                    message: 'SDS source is unavailable. Check the recording and metadata paths and permissions.' });
            }
            if (!diagnostics.length) { continue; }
            const key = JSON.stringify([sourceId, stream.id]);
            current.set(key, diagnostics);
            const prior = new Set(previous.get(key)?.map(entry => JSON.stringify(entry)));
            for (const diagnostic of diagnostics) {
                if (!prior.has(JSON.stringify(diagnostic))) { report(diagnostic); }
            }
        }
        for (const [key, diagnostics] of previous) {
            if (diagnostics.some(entry => entry.level !== 'info') && !current.get(key)?.some(entry => entry.level !== 'info')) {
                const { sourceId, streamId } = diagnostics[0];
                report({ sourceId, streamId, level: 'info', message: 'SDS source reading recovered; previous diagnostics cleared.' });
            }
        }
        previous = current;
        if (readFailure) {
            report({ level: 'info', sourceId, streamId: 'sds', message: 'SDS diagnostic access recovered.' });
            readFailure = false;
        }
    }

    function request() {
        if (!active) { return; }
        pending = true;
        if (loading) { return; }
        loading = true;
        void (async () => {
            try {
                while (active && pending) {
                    pending = false;
                    try {
                        const catalogue = await backend.getCatalogue(token);
                        // A notification that arrived during this read makes its result obsolete.
                        if (active && !pending) { publish(catalogue); }
                    } catch {
                        if (active && !pending && !readFailure) {
                            readFailure = true;
                            // Transport errors may contain endpoint credentials; do not copy their text to logs.
                            report({ level: 'error', sourceId, streamId: 'sds',
                                message: 'Could not read SDS source diagnostics. Reopen the recording to retry.' });
                        }
                    }
                }
            } finally { loading = false; }
        })();
    }
    const notification = (event: unknown) => { if (event === 'catalogue') { request(); } };
    backend.on('notification', notification);
    request();
    return { dispose() {
        active = false;
        pending = false;
        previous.clear();
        backend.off('notification', notification);
    } };
}
