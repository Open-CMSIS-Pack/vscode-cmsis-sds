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
import { createRequire } from 'node:module';
import path from 'node:path';
import { resolveSdsRecordingSourceOptions, type SdsFileBackendOptions, type SdsRecordingGroup } from './sdsSourceOptions';
import type { SdsSourceOptions } from './sdsSource';
import type { SdsDiagnosticBackend } from './sdsSourceDiagnostics';
export { observeSdsDiagnostics } from './sdsSourceDiagnostics';
export type { SdsSourceDiagnostic } from './sdsSourceDiagnostics';

export interface ViewerBinding {
    url: string;
    sourceId: string;
    token: string;
}

interface ViewerSelection {
    signalIds?: string[];
    groupIds?: string[];
}

type HostViewEvent =
    | [name: 'exportRequest', params: { format: 'html' | 'analysis' | 'csv' | 'tsv' }]
    | [name: 'addTagFile', params: { streamId?: string }]
    | [name: 'mediaControl', params: { streamId: string; action: 'play' | 'pause'; time: number }];

interface SdsBackend extends SdsDiagnosticBackend {
    openView(selection?: ViewerSelection): Promise<ViewerBinding>;
    closeView(token: string): Promise<void>;
    finalizeSource(): Promise<void>;
    assignSignals(tokens: string | string[], signalIds: string[]): Promise<void>;
    assignTree(tokens: string | string[], selection?: ViewerSelection): Promise<void>;
    onViewEvent(token: string, listener: (name: unknown, params: unknown) => void | Promise<void>): { dispose(): void };
    onStopped(listener: (error: Error) => void): { dispose(): void };
    sendViewEvent(token: string, ...event: HostViewEvent): Promise<boolean>;
    call(method: string, params: unknown, token: string, options?: { signal?: AbortSignal }): Promise<unknown>;
    dispose(): Promise<void>;
}

interface ControllerModule {
    BackendController: new (options: {
        adapterPath: string;
        sourceOptions: SdsSourceOptions;
    }) => SdsBackend;
}

export function createStandaloneSdsBackend(extensionPath: string, filePath: string): SdsBackend {
    return createSdsBackend(extensionPath, { filePath, format: 'standalone-data-size' });
}

export function createFileSdsBackend(extensionPath: string, filePath: string, options?: SdsFileBackendOptions, group?: SdsRecordingGroup): SdsBackend {
    return createSdsBackend(extensionPath, resolveSdsRecordingSourceOptions(filePath, options, group));
}

export function createSdsBackend(extensionPath: string, sourceOptions: SdsSourceOptions): SdsBackend {
    const directory = path.join(extensionPath, 'out', 'system-analyzer', 'backend');
    const { BackendController }: ControllerModule = createRequire(__filename)(path.join(directory, 'controller.js'));
    return new BackendController({
        adapterPath: path.join(directory, 'sds-source.js'),
        sourceOptions,
    });
}
