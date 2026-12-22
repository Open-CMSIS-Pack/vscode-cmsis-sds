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

import path from 'node:path';
import { attachViewActions } from './sdsViewActions';
import * as vscode from 'vscode';
import { createFileSdsBackend, observeSdsDiagnostics } from '../backend/systemAnalyzer';
import type { SdsioConfigManager } from '../controller/sdsioConfigManager';
import { exportSdsTable } from '../commands/sdsConvert';
import { writeSystemAnalyzerReport } from '../backend/reportService';
import { localViewerEndpoint, forwardedViewerEndpoint } from './systemAnalyzerEndpoint';
import { discoverSdsRecordingGroup, sdsProjectSourceOptions, type SdsFileBackendOptions, type SdsRecordingGroup } from '../backend/sdsSourceOptions';
import { parseSdsRecordingName, SDS_FILE_MATCHER } from '../sds/fileNames';
import { diag, DiagnosticSource } from '../diagnostics/sdsDiagnostics';
import { buildSystemAnalyzerHtml, type SystemAnalyzerRestoreState } from './systemAnalyzerHtml';

const viewType = 'arm-sds.systemAnalyzerPreview';

function isRecordingPath(value: unknown): value is string {
    return typeof value === 'string' && path.isAbsolute(value) && path.extname(value).toLowerCase() === '.sds';
}

function isRestoreState(state: unknown): state is SystemAnalyzerRestoreState {
    return typeof state === 'object' && state !== null && 'version' in state && state.version === 1 &&
        'filePath' in state && isRecordingPath(state.filePath) &&
        (!('configPath' in state) || (typeof state.configPath === 'string' && path.isAbsolute(state.configPath))) &&
        (!('live' in state) || state.live === true) &&
        Object.keys(state).every(key => key === 'version' || key === 'filePath' || key === 'configPath' || key === 'live');
}

function requireDesktop(): void {
    if (vscode.env.uiKind !== vscode.UIKind.Desktop) {
        throw new Error('This feature requires desktop VS Code.');
    }
}

function reportError(action: string, error: unknown): void {
    const message = `${action}: ${error instanceof Error ? error.message : String(error)}`;
    diag().error(DiagnosticSource.Extension, message);
    void vscode.window.showErrorMessage(message);
}

function memberSignature(group: SdsRecordingGroup): string {
    return JSON.stringify(group.files.map(file => process.platform === 'win32' ? path.normalize(file).toLowerCase() : path.normalize(file)));
}

function sameSourceSettings(filePath: string, group: SdsRecordingGroup, previous?: SdsFileBackendOptions, current?: SdsFileBackendOptions): boolean {
    const plain = (options?: SdsFileBackendOptions) => options && JSON.stringify({ ...options, streamNames: undefined });
    if (plain(previous) !== plain(current)) { return false; }
    const before = previous?.streamNames || new Set(), after = current?.streamNames || new Set();
    if (before.size === after.size && [...before].every(name => after.has(name))) { return true; }
    const updated = discoverSdsRecordingGroup(filePath, after);
    return group.identity === updated.identity && memberSignature(group) === memberSignature(updated);
}

export function registerSystemAnalyzerPreview(context: vscode.ExtensionContext, configManager: SdsioConfigManager,
    getViewModules: () => readonly string[] = () => []): () => Promise<void> {
    const active = new Set<() => Promise<void>>();
    const sessions = new Map<vscode.WebviewPanel, { actions: ReturnType<typeof attachViewActions>; export: () => Promise<void> }>();
    const openGroups = new Map<string, { panel: vscode.WebviewPanel; members: string }>();
    const assets = () => vscode.Uri.joinPath(context.extensionUri, 'out', 'system-analyzer', 'assets');
    const options = () => ({ enableScripts: true, localResourceRoots: [assets()] });
    let shuttingDown = false;

    function resolveRecording(state: SystemAnalyzerRestoreState) {
        const config = state.configPath === undefined ? undefined : configManager.getConfig();
        const sourceOptions = sdsProjectSourceOptions(state.filePath, config, state.configPath, state.live);
        const group = discoverSdsRecordingGroup(state.filePath, sourceOptions?.streamNames);
        const configPath = state.configPath && (process.platform === 'win32' ? path.normalize(state.configPath).toLowerCase() : path.normalize(state.configPath));
        const groupKey = SDS_FILE_MATCHER.test(path.basename(state.filePath))
            ? JSON.stringify([group.identity, state.live === true, configPath]) : undefined;
        return { group, groupKey, sourceOptions };
    }

    async function mount(panel: vscode.WebviewPanel, state: SystemAnalyzerRestoreState,
        recording: ReturnType<typeof resolveRecording>): Promise<void> {
        const { group, groupKey, sourceOptions } = recording;
        panel.webview.options = options();
        panel.title = parseSdsRecordingName(path.basename(state.filePath))?.label ?? path.basename(state.filePath);
        const modules = getViewModules();
        const backend = createFileSdsBackend(context.extensionPath, state.filePath, { ...sourceOptions, preview: true }, group);
        if (groupKey !== undefined) { openGroups.set(groupKey, { panel, members: memberSignature(group) }); }
        let events: vscode.Disposable | undefined;
        let diagnostics: vscode.Disposable | undefined;
        let stopped: vscode.Disposable | undefined;
        let configChanged: vscode.Disposable | undefined;
        let closing: Promise<void> | undefined;
        const lifetime = new AbortController();
        let actions: ReturnType<typeof attachViewActions> | undefined;

        function close(): Promise<void> {
            return closing ??= cleanup();
        }

        async function cleanup(): Promise<void> {
            lifetime.abort();
            if (groupKey !== undefined && openGroups.get(groupKey)?.panel === panel) { openGroups.delete(groupKey); }
            actions?.dispose();
            sessions.delete(panel);
            configChanged?.dispose();
            events?.dispose();
            diagnostics?.dispose();
            stopped?.dispose();
            try {
                await backend.dispose();
            } catch (error) {
                reportError('Could not shut down the SDS Data View backend', error);
            } finally {
                active.delete(close);
                disposed.dispose();
            }
        }

        const disposed = panel.onDidDispose(() => { void close(); });
        active.add(close);
        try {
            if (state.configPath !== undefined) {
                configChanged = configManager.onDidChangeConfig(() => {
                    const current = configManager.getConfig();
                    if (configManager.getConfigFile() === state.configPath &&
                        sameSourceSettings(state.filePath, group, sourceOptions, sdsProjectSourceOptions(state.filePath, current, state.configPath, state.live))) {
                        actions?.refresh();
                        return;
                    }
                    panel.dispose();
                    void vscode.window.showWarningMessage('SDSIO source settings changed. Reopen the SDS Data View to apply them.');
                });
            }
            const binding = await backend.openView();
            if (closing) { return; }
            stopped = backend.onStopped(error => {
                reportError('SDS Data View backend stopped', error);
                panel.dispose();
            });
            events = backend.onViewEvent(binding.token, (name, params) => {
                if (name === 'ready' || name === 'viewState' || name === 'panelChoices') { return; }
                if (name === 'openSignal' || name === 'openMedia') {
                    const error = new Error(name === 'openSignal'
                        ? 'Separate signal windows are unavailable here. Inspect the signal in its timeline lane.'
                        : 'Separate media windows are unavailable here. Use the sidebar preview, filmstrip and playback controls.');
                    reportError('SDS Data View', error);
                    throw error;
                }
                if (name === 'export' && params !== null && typeof params === 'object' && 'format' in params &&
                    (params.format === 'html' || params.format === 'analysis' || params.format === 'csv' || params.format === 'tsv')) {
                    const format = params.format;
                    const table = format === 'csv' || format === 'tsv';
                    return (async () => {
                        let narrative: string | undefined;
                        if (format === 'analysis') {
                            narrative = await vscode.window.showInputBox({ title: 'Analysis report',
                                prompt: 'Optional report narrative. Evidence is computed locally from the full recording; no model or external service is used.' });
                            if (narrative === undefined || closing) { return; }
                            narrative ||= 'Measurements from the full recording.';
                        }
                        const destination = await vscode.window.showSaveDialog({ filters: table ? { 'Data table': [format] } : { 'Interactive HTML': ['html'] },
                            defaultUri: vscode.Uri.file(state.filePath.replace(/\.sds$/i, table ? '.' + format : '.html')),
                            title: table ? 'Export selected table' : 'Export full recording' });
                        if (!destination || closing) { return; }
                        if (destination.scheme !== 'file' && !(vscode.env.remoteName && destination.scheme === 'vscode-remote')) {
                            throw new Error('Choose an export file on the extension host.');
                        }
                        const capture = await backend.call('exportCapture', {}, binding.token, { signal: lifetime.signal });
                        if (table) {
                            await exportSdsTable(context.extensionPath, destination.fsPath, capture, format, params, group.files, lifetime.signal);
                        } else {
                            await writeSystemAnalyzerReport(context.extensionPath, destination.fsPath, capture, {
                                ...(narrative === undefined ? {} : { narrative }), state: params, signal: lifetime.signal, modules, ...(actions && { presentation: actions.presentation() }),
                            });
                        }
                    })().catch(error => {
                        if (!closing) { reportError('Could not export from SDS Data View', error); }
                        throw error;
                    });
                }
                const error = new Error('This action is not available.');
                reportError('SDS Data View', error);
                throw error;
            });
            diagnostics = observeSdsDiagnostics(backend, binding.token, entry => {
                diag()[entry.level](DiagnosticSource.Viewer, entry.message);
            });
            let forwardedEndpoint: string | undefined;
            if (vscode.env.remoteName) {
                const local = localViewerEndpoint(binding.url);
                local.protocol = 'http:';
                const forwarded = await vscode.env.asExternalUri(vscode.Uri.parse(local.href)).then(value => value, () => {
                    // A tunnel error may contain a credential-bearing URL.
                    throw new Error('Could not forward the backend endpoint. Reopen the view to retry.');
                });
                if (closing) { return; }
                // Forward HTTP first: VS Code's tunnel API does not map WebSocket schemes.
                const endpoint = new URL(forwarded.toString());
                if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:') {
                    throw new Error('Unsupported backend forwarding protocol.');
                }
                endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
                forwardedEndpoint = forwardedViewerEndpoint(endpoint.href).href;
            }
            actions = attachViewActions(panel, group.files, sourceOptions?.streamNames ? state.configPath : undefined,
                () => configManager.getConfigFile(), error => reportError('SDS Data View', error),
                message => diag().warn(DiagnosticSource.Viewer, message));
            sessions.set(panel, { actions, export: async () => {
                const format = await vscode.window.showQuickPick(['html', 'analysis', 'csv', 'tsv'], { title: 'Export SDS Data view' });
                if (!closing && (format === 'html' || format === 'analysis' || format === 'csv' || format === 'tsv')) {
                    await backend.sendViewEvent(binding.token, 'exportRequest', { format });
                }
            } });
            panel.webview.html = buildSystemAnalyzerHtml(binding, panel.webview.asWebviewUri(assets()).toString(),
                panel.webview.cspSource, state, forwardedEndpoint, modules, actions.presentation());
        } catch (error) {
            if (closing) { return; }
            await close();
            throw error;
        }
    }

    async function openRecording(state: SystemAnalyzerRestoreState, restored?: vscode.WebviewPanel): Promise<void> {
        if (restored && state.configPath !== undefined && state.configPath !== configManager.getConfigFile()) {
            throw new Error('The SDSIO configuration for this view is no longer active. Reopen the recording to use the current configuration.');
        }
        const recording = resolveRecording(state);
        const { group, groupKey } = recording;
        const existing = groupKey && openGroups.get(groupKey);
        if (existing && existing.panel !== restored) {
            if (existing.members === memberSignature(group)) {
                restored?.dispose();
                existing.panel.reveal();
                return;
            }
            existing.panel.dispose();
        }
        const panel = restored ?? vscode.window.createWebviewPanel(viewType, 'System Analyzer', vscode.ViewColumn.Active,
            { ...options(), retainContextWhenHidden: true });
        try {
            await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Loading SDS recording' },
                () => mount(panel, state, recording));
        } catch (error) {
            if (!restored) { panel.dispose(); }
            throw error;
        }
    }

    async function open(live?: true, argument?: unknown): Promise<void> {
        try {
            requireDesktop();
            const supplied = typeof argument === 'string' ? { scheme: 'file', fsPath: argument } :
                argument !== null && typeof argument === 'object' && 'filePath' in argument
                    ? { scheme: 'file', fsPath: argument.filePath } : argument;
            const file: unknown = supplied === undefined ? (await vscode.window.showOpenDialog({ canSelectMany: false,
                filters: { 'SDS files': ['sds'] }, title: 'Select SDS data file' }))?.[0] : supplied;
            if (!file || shuttingDown) { return; }
            if (typeof file !== 'object' || !('scheme' in file) || !('fsPath' in file) ||
                (file.scheme !== 'file' && !(vscode.env.remoteName && file.scheme === 'vscode-remote')) || !isRecordingPath(file.fsPath)) {
                throw new Error('Select an SDS recording on the extension host.');
            }
            const configPath = configManager.getConfigFile();
            const state: SystemAnalyzerRestoreState = { version: 1, filePath: file.fsPath,
                ...(configPath === undefined ? {} : { configPath }), ...(live && { live }) };
            await openRecording(state);
        } catch (error) {
            reportError('Could not open SDS Data View', error);
        }
    }

    context.subscriptions.push(vscode.commands.registerCommand('arm-sds.exportDataView', () =>
        [...sessions].find(([panel]) => panel.active)?.[1].export()),
    vscode.commands.registerCommand('arm-sds.restoreStreams', async () => {
        const hidden = new Map([...sessions.values()].flatMap(({ actions }) => actions.hidden().map(name => [name, actions] as const)));
        const choice = await vscode.window.showQuickPick([...hidden.keys()], { title: 'Restore hidden SDS stream' });
        if (choice) { await hidden.get(choice)?.restore(choice); }
    }),
    vscode.commands.registerCommand('arm-sds.openSystemAnalyzerPreview', (argument?: unknown) => open(undefined, argument)),
    vscode.commands.registerCommand('arm-sds.openSystemAnalyzerLivePreview', (argument?: unknown) => open(true, argument)), vscode.window.registerWebviewPanelSerializer(viewType, {
        async deserializeWebviewPanel(panel, state: unknown) {
            try {
                if (shuttingDown) { panel.dispose(); return; }
                if (!isRestoreState(state)) { throw new Error('Invalid saved recording details.'); }
                requireDesktop();
                await openRecording(state, panel);
            } catch (error) {
                panel.dispose();
                reportError('Could not restore SDS Data View', error);
            }
        },
    }));

    return async () => {
        shuttingDown = true;
        await Promise.all([...active].map(close => close()));
    };
}
