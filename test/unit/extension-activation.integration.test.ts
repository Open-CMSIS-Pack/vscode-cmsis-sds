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

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const monitorStartMock = vi.fn(async () => undefined);
const createTreeViewMock = vi.fn();
const createWebviewPanelMock = vi.fn();
const registerWebviewPanelSerializerMock = vi.fn((_viewType: string, _serializer: vscode.WebviewPanelSerializer) => ({ dispose: vi.fn() }));
const previewBackend = vi.hoisted(() => ({
    openView: vi.fn(), call: vi.fn(), closeView: vi.fn(), dispose: vi.fn(), onViewEvent: vi.fn(), onStopped: vi.fn(),
}));
const createPreviewBackend = vi.hoisted(() => vi.fn(() => previewBackend));
const observePreviewDiagnostics = vi.hoisted(() => vi.fn(() => ({ dispose: vi.fn() })));
vi.mock('../../src/backend/systemAnalyzer', () => ({ createFileSdsBackend: createPreviewBackend, observeSdsDiagnostics: observePreviewDiagnostics }));
const writePreviewReport = vi.hoisted(() => vi.fn());
const writePreviewTable = vi.hoisted(() => vi.fn());
vi.mock('../../src/commands/sdsConvert', () => ({ exportSdsTable: writePreviewTable, exportSdsCsv: vi.fn() }));
vi.mock('../../src/backend/reportService', () => ({ writeSystemAnalyzerReport: writePreviewReport,
    createReportService: () => ({ createReport: vi.fn(), dispose: vi.fn() }) }));
const executeCommandMock = vi.fn<(id: string, ...args: unknown[]) => Promise<unknown>>(async () => undefined);
const registerCommandMock = vi.fn((_id: string, callback: (...args: unknown[]) => unknown) => callback);
const onDidChangeConfigurationMock = vi.fn(() => ({ dispose: vi.fn() }));
const mockEnv = { uiKind: 1, remoteName: undefined as string | undefined, asExternalUri: vi.fn() };

let checkboxHandler: ((changes: { items: Array<[unknown, number]> }) => void) | undefined;

const sdsIoServiceMethods = {
    canConnect: vi.fn(() => true),
    canDisconnect: vi.fn(() => false),
    canPlay: vi.fn(() => true),
    canRecord: vi.fn(() => true),
    canStop: vi.fn(() => false),
    onDidChange: vi.fn(() => ({ dispose: vi.fn() })),
    setEnabledByTreeItems: vi.fn(),
    connectServer: vi.fn(async () => true),
    disconnectServer: vi.fn(async () => undefined),
    play: vi.fn(),
    record: vi.fn(),
    stop: vi.fn(),
    renameFlag: vi.fn(async () => undefined),
    shutdown: vi.fn(async () => undefined),
};

const explorerProviderMethods = {
    refresh: vi.fn(),
    refreshFiles: vi.fn(),
    refreshFlags: vi.fn(),
    dispose: vi.fn(),
};

const configManagerMethods = {
    dispose: vi.fn(),
    setConfigFile: vi.fn(),
    getConfigFile: vi.fn<() => string | undefined>(() => undefined),
    getConfig: vi.fn(),
    onDidChangeConfig: vi.fn((_listener: () => void) => ({ dispose: vi.fn() })),
};

vi.mock('vscode', () => {
    createTreeViewMock.mockImplementation(() => ({
        title: 'SDS: Files',
        message: '',
        onDidChangeCheckboxState: (handler: (changes: { items: Array<[unknown, number]> }) => void) => {
            checkboxHandler = handler;
            return { dispose: vi.fn() };
        },
        dispose: vi.fn(),
    }));

    return {
        ProgressLocation: { Window: 10 },
        window: {
            withProgress: vi.fn((_options, run) => run()),
            createTreeView: createTreeViewMock,
            createWebviewPanel: createWebviewPanelMock,
            registerWebviewPanelSerializer: registerWebviewPanelSerializerMock,
            showErrorMessage: vi.fn(),
            showWarningMessage: vi.fn(),
            showInformationMessage: vi.fn(),
            showQuickPick: vi.fn(),
            showOpenDialog: vi.fn(),
            showInputBox: vi.fn(),
            showSaveDialog: vi.fn(),
            showTextDocument: vi.fn(),
        },
        workspace: {
            workspaceFolders: [],
            onDidChangeConfiguration: onDidChangeConfigurationMock,
            getConfiguration: vi.fn(() => ({
                get: vi.fn(() => ''),
                update: vi.fn(async () => undefined),
            })),
            findFiles: vi.fn(async () => []),
            openTextDocument: vi.fn(async () => ({ uri: { fsPath: '' } })),
            asRelativePath: vi.fn(() => ''),
            getWorkspaceFolder: vi.fn(() => undefined),
        },
        commands: {
            executeCommand: executeCommandMock,
            registerCommand: registerCommandMock,
        },
        Uri: {
            file: (fsPath: string) => ({ fsPath }),
            parse: (value: string) => ({ toString: () => value }),
            joinPath: (base: { fsPath: string }, ...segments: string[]) => ({ fsPath: path.join(base.fsPath, ...segments) }),
        },
        env: mockEnv,
        UIKind: { Desktop: 1 },
        ViewColumn: { Active: -1 },
        ConfigurationTarget: {
            Workspace: 0,
        },
    };
});

vi.mock('../../src/diagnostics/sdsDiagnostics', () => {
    const diagnostics = {
        outputChannel: { dispose: vi.fn() },
        writeBanner: vi.fn(),
        info: vi.fn(),
        error: vi.fn(),
        clear: vi.fn(),
        show: vi.fn(),
        dispose: vi.fn(),
    };

    return {
        DiagnosticSource: { Extension: 'Extension', Server: 'Server' },
        SdsDiagnostics: { getInstance: () => diagnostics },
        diag: () => diagnostics,
    };
});

vi.mock('../../src/recorder/sdsio/sdsIoMonitorClient', () => {
    class SdsioMonitorClient {
        start = monitorStartMock;
        stop = vi.fn();
    }

    return {
        SdsioMonitorClient,
    };
});

vi.mock('../../src/controller/sdsioConfigManager', () => {
    class SdsioConfigManager {
        dispose = configManagerMethods.dispose;
        setConfigFile = configManagerMethods.setConfigFile;
        getConfigFile = configManagerMethods.getConfigFile;
        getConfig = configManagerMethods.getConfig;
        onDidChangeConfig = configManagerMethods.onDidChangeConfig;
    }

    return {
        SdsioConfigManager,
    };
});

vi.mock('../../src/providers/sdsIoControlService', () => {
    class SdsIoControlService {
        canConnect = sdsIoServiceMethods.canConnect;
        canDisconnect = sdsIoServiceMethods.canDisconnect;
        canPlay = sdsIoServiceMethods.canPlay;
        canRecord = sdsIoServiceMethods.canRecord;
        canStop = sdsIoServiceMethods.canStop;
        onDidChange = sdsIoServiceMethods.onDidChange;
        setEnabledByTreeItems = sdsIoServiceMethods.setEnabledByTreeItems;
        connectServer = sdsIoServiceMethods.connectServer;
        disconnectServer = sdsIoServiceMethods.disconnectServer;
        play = sdsIoServiceMethods.play;
        record = sdsIoServiceMethods.record;
        stop = sdsIoServiceMethods.stop;
        renameFlag = sdsIoServiceMethods.renameFlag;
        shutdown = sdsIoServiceMethods.shutdown;
    }

    return {
        SdsIoControlService,
    };
});

vi.mock('../../src/providers/sdsExplorerProvider', () => {
    class SdsTreeItem {
        constructor(public label: string, public itemType: string, public filePath: string) { }
    }

    class SdsExplorerProvider {
        refresh = explorerProviderMethods.refresh;
        refreshFiles = explorerProviderMethods.refreshFiles;
        refreshFlags = explorerProviderMethods.refreshFlags;
        dispose = explorerProviderMethods.dispose;
    }

    return {
        SdsExplorerProvider,
        SdsTreeItem,
    };
});

vi.mock('../../src/sds', () => ({
    parseSdsFile: vi.fn(),
    decodeAllRecords: vi.fn(),
    parseMetadataFile: vi.fn(),
    exportToCsv: vi.fn(),
    SDS_METADATA_EXTENSION: '.sds.yml',
}));

describe('activate integration wiring', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        executeCommandMock.mockReset();
        executeCommandMock.mockResolvedValue(undefined);
        checkboxHandler = undefined;
    });

    it('creates only sdsExplorer tree and routes checkbox changes to sdsFlag items', async () => {
        const extension = await import('../../src/extension');

        const context = {
            subscriptions: [] as Array<{ dispose?: () => void }>,
            extensionPath: 'c:/workspace/ext',
            extensionUri: { fsPath: 'c:/workspace/ext' },
        };

        extension.activate(context as never);

        expect(createTreeViewMock).toHaveBeenCalledWith('sdsExplorer', expect.objectContaining({
            showCollapseAll: true,
        }));
        expect(createTreeViewMock).not.toHaveBeenCalledWith('sdsIOInterface', expect.anything());
        expect(monitorStartMock).not.toHaveBeenCalled();

        expect(checkboxHandler).toBeTypeOf('function');
        checkboxHandler?.({
            items: [
                [{ itemType: 'sdsFlag', filePath: 'flag-0' }, 1],
                [{ itemType: 'sdsFile', filePath: 'stream.0.sds' }, 1],
            ],
        });

        expect(sdsIoServiceMethods.setEnabledByTreeItems).toHaveBeenCalledWith([
            [{ itemType: 'sdsFlag', filePath: 'flag-0' }, 1],
        ]);
    });

    it('registers only the System Analyzer serializer and retires legacy viewer restoration', async () => {
        const extension = await import('../../src/extension');
        const context = {
            subscriptions: [] as unknown[],
            extensionPath: 'c:/workspace/ext',
            extensionUri: { fsPath: 'c:/workspace/ext' },
        };
        extension.activate(context as never);
        expect(registerWebviewPanelSerializerMock.mock.calls.map(([type]) => type)).toEqual(['arm-sds.systemAnalyzerPreview']);
        expect(context.subscriptions).toContain(registerWebviewPanelSerializerMock.mock.results[0].value);
        expect(createWebviewPanelMock).not.toHaveBeenCalled();
    });

    it.each(['direct path', 'direct URI', 'sidebar item', 'numeric alias', 'media alias', 'quick open', 'file picker'])(
        'opens only System Analyzer from %s through the normal recording factory', async entry => {
            const extension = await import('../../src/extension');
            const editor = await import('vscode');
            const root = path.join(os.tmpdir(), 'test-sds-routing');
            const filePath = path.join(root, 'capture.0.sds');
            const uri = { ...editor.Uri.file(filePath), scheme: 'file' };
            let disposed: (() => void) | undefined;
            const panel = {
                webview: { html: '', cspSource: 'https://webview.invalid', options: {},
                    asWebviewUri: vi.fn(() => 'https://webview.invalid/assets') },
                onDidDispose: (listener: () => void) => { disposed = listener; return { dispose: () => { disposed = undefined; } }; },
                dispose: vi.fn(() => disposed?.()),
            };
            createWebviewPanelMock.mockReturnValueOnce(panel);
            previewBackend.openView.mockResolvedValue({ url: 'ws://127.0.0.1:12345/viewer', token: 'routing-token', sourceId: 'routing-source' });
            previewBackend.onViewEvent.mockReturnValue({ dispose: vi.fn() });
            previewBackend.onStopped.mockReturnValue({ dispose: vi.fn() });
            configManagerMethods.getConfigFile.mockReturnValue(undefined);
            extension.activate({ subscriptions: [], extensionPath: root, extensionUri: { fsPath: root } } as never);
            const command = (id: string) => {
                const callback = registerCommandMock.mock.calls.find(([registered]) => registered === id)?.[1];
                if (!callback) { throw new Error(`Command was not registered: ${id}`); }
                return callback;
            };
            executeCommandMock.mockImplementation(async (id, ...args) => command(id)(...args));
            try {
                if (entry === 'file picker') {
                    vi.mocked(editor.window.showOpenDialog).mockResolvedValueOnce([uri]);
                    await command('arm-sds.openSystemAnalyzerPreview')();
                } else if (entry === 'quick open') {
                    vi.mocked(editor.workspace.findFiles).mockResolvedValueOnce([uri]);
                    vi.mocked(editor.window.showQuickPick).mockImplementationOnce(async (items: unknown) => Array.isArray(items) ? items[0] : undefined);
                    await command('arm-sds.quickOpen')();
                } else if (entry === 'numeric alias' || entry === 'media alias') {
                    await command(entry === 'numeric alias' ? 'arm-sds.openViewer' : 'arm-sds.openMediaViewer')(filePath);
                } else {
                    await command('arm-sds.openSystemAnalyzerPreview')(entry === 'direct path' ? filePath : entry === 'direct URI' ? uri : { filePath, itemType: 'sdsFile' });
                }
                if (entry === 'file picker') expect(editor.window.showOpenDialog).toHaveBeenCalledOnce();
                else expect(editor.window.showOpenDialog).not.toHaveBeenCalled();
                expect(createWebviewPanelMock).toHaveBeenCalledOnce();
                expect(createWebviewPanelMock.mock.calls[0].slice(0, 2)).toEqual(['arm-sds.systemAnalyzerPreview', 'System Analyzer']);
                expect(createPreviewBackend).toHaveBeenCalledOnce();
                expect(createPreviewBackend).toHaveBeenCalledWith(root, filePath, { preview: true },
                    expect.objectContaining({ files: expect.arrayContaining([filePath]) }));
                expect(panel.webview.html).toContain('https://webview.invalid/assets/viewer.js');
                expect(editor.window.showErrorMessage).not.toHaveBeenCalled();
                if (entry.endsWith('alias') || entry === 'quick open') {
                    expect(executeCommandMock).toHaveBeenCalledWith('arm-sds.openSystemAnalyzerPreview', filePath);
                }
            } finally {
                await extension.deactivate();
            }
            expect(previewBackend.dispose).toHaveBeenCalledOnce();
        },
    );

    it('reuses pending and restored acquisition panels, releases closed or failed views, and separates live and standalone views', async () => {
        const extension = await import('../../src/extension');
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-group-routing-'));
        for (const name of ['accel.walk.sds', 'camera.walk.p.sds', 'audio.walk.sds']) fs.writeFileSync(path.join(root, name), '');
        const makePanel = () => {
            let listener: (() => void) | undefined;
            return { webview: { html: '', cspSource: 'https://webview.invalid', options: {}, asWebviewUri: () => 'https://webview.invalid/assets' },
                onDidDispose: (callback: () => void) => { listener = callback; return { dispose: () => { listener = undefined; } }; },
                reveal: vi.fn(), dispose: vi.fn(() => listener?.()),
            };
        };
        createWebviewPanelMock.mockImplementation(makePanel);
        const configPath = path.join(root, 'test.sdsio.yml');
        configManagerMethods.getConfigFile.mockReturnValue(configPath);
        configManagerMethods.getConfig.mockReturnValue({ workdir: root, streamNames: new Set(['accel', 'camera', 'audio', 'imu']) });
        const binding = { url: 'ws://127.0.0.1:12345/viewer', token: 'group-token', sourceId: 'group-source' };
        previewBackend.openView.mockResolvedValue(binding);
        previewBackend.onViewEvent.mockReturnValue({ dispose: vi.fn() });
        previewBackend.onStopped.mockReturnValue({ dispose: vi.fn() });
        let release: (value: typeof binding) => void = () => {};
        previewBackend.openView.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
        extension.activate({ subscriptions: [], extensionPath: root, extensionUri: { fsPath: root } } as never);
        const command = (id: string) => registerCommandMock.mock.calls.find(([registered]) => registered === id)![1];
        const open = command('arm-sds.openSystemAnalyzerPreview');
        try {
            const pending = open(path.join(root, 'accel.walk.sds'));
            await open({ filePath: path.join(root, 'camera.walk.p.sds'), itemType: 'sdsFile' });
            expect(createWebviewPanelMock).toHaveBeenCalledOnce();
            expect(createPreviewBackend).toHaveBeenCalledOnce();
            const first = createWebviewPanelMock.mock.results[0].value;
            expect(first.reveal).toHaveBeenCalledOnce();
            const restored = makePanel();
            const serializer = registerWebviewPanelSerializerMock.mock.calls.find(([type]) => type === 'arm-sds.systemAnalyzerPreview')![1];
            await serializer.deserializeWebviewPanel(restored as never, { version: 1, configPath, filePath: path.join(root, 'audio.walk.sds') });
            expect(restored.dispose).toHaveBeenCalledOnce();
            expect(createPreviewBackend).toHaveBeenCalledOnce();
            release(binding); await pending;
            first.dispose();
            await open(path.join(root, 'camera.walk.p.sds'));
            expect(createPreviewBackend).toHaveBeenCalledTimes(2);
            const added = path.join(root, 'imu.walk.sds');
            fs.writeFileSync(added, '');
            await open(added);
            expect(createPreviewBackend).toHaveBeenCalledTimes(3);
            expect(createWebviewPanelMock.mock.results[1].value.dispose).toHaveBeenCalledOnce();
            expect(createPreviewBackend.mock.calls[2][3].files).toContain(added);
            fs.unlinkSync(added);
            await open(path.join(root, 'accel.walk.sds'));
            expect(createPreviewBackend).toHaveBeenCalledTimes(4);
            expect(createWebviewPanelMock.mock.results[2].value.dispose).toHaveBeenCalledOnce();
            expect(createPreviewBackend.mock.calls[3][3].files).not.toContain(added);
            await command('arm-sds.openSystemAnalyzerLivePreview')(path.join(root, 'accel.walk.sds'));
            expect(createPreviewBackend).toHaveBeenCalledTimes(5);
            await open(path.join(root, 'standalone.sds')); await open(path.join(root, 'standalone.sds'));
            expect(createPreviewBackend).toHaveBeenCalledTimes(7);
            const editor = await import('vscode');
            const { diag } = await import('../../src/diagnostics/sdsDiagnostics');
            const reason = 'SDS backend startup timed out after 10000 ms.';
            previewBackend.openView.mockRejectedValueOnce(new Error(reason));
            await open(path.join(root, 'accel.1.sds'));
            const message = 'Could not open SDS Data View: ' + reason;
            expect(editor.window.showErrorMessage).toHaveBeenCalledWith(message);
            expect(diag().error).toHaveBeenCalledWith('Extension', message);
            await open(path.join(root, 'camera.1.p.sds'));
            expect(createPreviewBackend).toHaveBeenCalledTimes(9);
            await open(path.join(root, 'other.walk.sds'));
            await open(path.join(root, 'unlisted.walk.sds'));
            expect(createPreviewBackend).toHaveBeenCalledTimes(11);
            expect(createPreviewBackend.mock.calls[9][3].files).toEqual([path.join(root, 'other.walk.sds')]);
            expect(createWebviewPanelMock.mock.results[3].value.dispose).not.toHaveBeenCalled();
        } finally {
            release(binding);
            await extension.deactivate();
            configManagerMethods.getConfigFile.mockReturnValue(undefined);
            configManagerMethods.getConfig.mockReset();
            createWebviewPanelMock.mockReset();
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it.each(['restored', 'live opened', 'live restored', 'invalid live mode', 'invalid state', 'stale config', 'invalid endpoint', 'disposed during startup', 'late authorization', 'worker exited',
        'metadata directory changed', 'work directory changed', 'configuration switched', 'settings changed during startup', 'stream association changed'])(
        'manages the System Analyzer binding when %s', async scenario => {
            const extension = await import('../../src/extension');
            const editor = await import('vscode');
            const root = path.join(os.tmpdir(), 'test-sds-extension');
            const workdir = path.join(root, 'data');
            const filePath = path.join(workdir, 'camera.0.sds');
            const configPath = path.join(root, 'active.sdsio.yml');
            const live = scenario === 'live opened' || scenario === 'live restored';
            const streamChanged = scenario === 'stream association changed';
            const config = { workdir, metadir: path.join(root, 'metadata'), streamNames: new Set(streamChanged ? ['camera'] : []) };
            const settingsChanged = streamChanged || ['metadata directory changed', 'work directory changed', 'configuration switched', 'settings changed during startup'].includes(scenario);
            const configured = settingsChanged || scenario === 'restored' || scenario === 'live restored';
            const binding = { url: scenario === 'invalid endpoint' ? 'ws://example.invalid/viewer' : 'ws://127.0.0.1:12345/viewer',
                token: 'fresh-token', sourceId: 'new-source' };
            const unsubscribe = vi.fn();
            const unsubscribeStopped = vi.fn();
            previewBackend.onViewEvent.mockReturnValue({ dispose: unsubscribe });
            previewBackend.onStopped.mockReturnValue({ dispose: unsubscribeStopped });
            previewBackend.openView.mockResolvedValue(binding);
            let disposed: (() => void) | undefined;
            const panel = {
                webview: { html: '', cspSource: 'https://webview.invalid', options: {},
                    asWebviewUri: vi.fn(() => 'https://webview.invalid/assets') },
                onDidDispose: (listener: () => void) => {
                    disposed = listener;
                    return { dispose: () => { disposed = undefined; } };
                },
                dispose: vi.fn(() => disposed?.()),
            };
            if (scenario === 'disposed during startup' || scenario === 'late authorization') {
                previewBackend.openView.mockImplementationOnce(async () => {
                    panel.dispose();
                    if (scenario === 'late authorization') { return binding; }
                    throw new Error('Backend closed during startup');
                });
            }
            function changeSettings() {
                const listener = configManagerMethods.onDidChangeConfig.mock.calls[0][0];
                configManagerMethods.getConfigFile.mockReturnValueOnce(configPath);
                configManagerMethods.getConfig.mockReturnValueOnce({ ...config, streamNames: new Set([...config.streamNames, 'unrelated']) });
                listener();
                expect(panel.dispose).not.toHaveBeenCalled();
                configManagerMethods.getConfigFile.mockReturnValueOnce(scenario === 'configuration switched' ? undefined : configPath);
                const changedConfig = streamChanged ? { ...config, streamNames: new Set(['unrelated']) } : scenario === 'configuration switched' ? config :
                    { ...config, [scenario === 'work directory changed' ? 'workdir' : 'metadir']: root };
                configManagerMethods.getConfig.mockReturnValueOnce(changedConfig);
                listener();
            }
            if (scenario === 'settings changed during startup') {
                previewBackend.openView.mockImplementationOnce(async () => {
                    changeSettings();
                    return binding;
                });
            }
            extension.activate({ subscriptions: [], extensionPath: root, extensionUri: { fsPath: root } } as never);
            if (configured) {
                configManagerMethods.getConfigFile.mockReturnValueOnce(configPath);
                configManagerMethods.getConfig.mockReturnValueOnce(config);
            }
            const serializer = registerWebviewPanelSerializerMock.mock.calls.find(([type]) => type === 'arm-sds.systemAnalyzerPreview')?.[1];
            if (!serializer) { throw new Error('Expected a preview serializer'); }
            const state = { version: 1, filePath,
                ...(scenario === 'stale config' || configured ? { configPath } : {}),
                ...(live || scenario === 'invalid live mode' ? { live } : {}),
                ...(scenario === 'invalid state' ? { token: 'old-token' } : {}) };
            if (scenario === 'live opened') {
                createWebviewPanelMock.mockReturnValueOnce(panel);
                vi.mocked(editor.window.showOpenDialog).mockResolvedValueOnce([{ ...editor.Uri.file(filePath), scheme: 'file' }]);
                const command = registerCommandMock.mock.calls.find(([id]) => id === 'arm-sds.openSystemAnalyzerLivePreview')?.[1];
                if (!command) { throw new Error('Expected a live preview command'); }
                await command();
            } else {
                await serializer.deserializeWebviewPanel(panel as unknown as vscode.WebviewPanel, state);
            }

            if (scenario === 'invalid state' || scenario === 'invalid live mode' || scenario === 'stale config') {
                expect(createPreviewBackend).not.toHaveBeenCalled();
                expect(panel.dispose).toHaveBeenCalledOnce();
                expect(editor.window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining(scenario === 'stale config'
                    ? 'configuration for this view is no longer active' : 'Could not restore SDS Data View: Invalid saved recording details.'));
                await extension.deactivate();
                return;
            }
            expect(createPreviewBackend).toHaveBeenCalledWith(root, filePath,
                configured ? { preview: true, workdir, metadir: config.metadir, streamNames: config.streamNames, ...(streamChanged ? { streamName: 'camera' } : {}), ...(live && { live }) } : live ? { preview: true, live } : { preview: true },
                expect.objectContaining({ files: expect.arrayContaining([filePath]) }));
            if (scenario === 'restored' || live || scenario === 'worker exited' || (settingsChanged && scenario !== 'settings changed during startup')) {
                expect(panel.webview.options).toEqual({ enableScripts: true, localResourceRoots: [{ fsPath: path.join(root, 'out', 'system-analyzer', 'assets') }] });
                expect(panel.webview.html).toContain('https://webview.invalid/assets/viewer.js');
                expect(panel.webview.html).toContain(`host.setState(${JSON.stringify(state)});`);
                expect(panel.webview.html).toContain('"token":"fresh-token"');
                if (scenario === 'worker exited') {
                    previewBackend.onStopped.mock.calls[0][0](new Error('Worker exited unexpectedly'));
                    expect(editor.window.showErrorMessage).toHaveBeenCalledWith('SDS Data View backend stopped: Worker exited unexpectedly');
                    expect(panel.dispose).toHaveBeenCalledOnce();
                } else if (settingsChanged) {
                    changeSettings();
                } else {
                    const listener = previewBackend.onViewEvent.mock.calls[0][1];
                    expect(() => listener('viewState', { cursor: 1 })).not.toThrow();
                    expect(() => listener('openSignal', {})).toThrow('Separate signal windows are unavailable');
                    expect(() => listener('openMedia', {})).toThrow('Separate media windows are unavailable');
                    expect(() => listener('export', { format: 'unsupported' })).toThrow('This action is not available');
                }
            } else {
                expect(panel.webview.html).toBe('');
                expect(panel.dispose).toHaveBeenCalledOnce();
            }
            if (scenario === 'live opened') { panel.dispose(); }
            await extension.deactivate();
            expect(previewBackend.dispose).toHaveBeenCalledOnce();
            expect(previewBackend.closeView).not.toHaveBeenCalled();
            if (settingsChanged) {
                expect(panel.dispose).toHaveBeenCalledOnce();
                expect(editor.window.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining('Reopen the SDS Data View'));
            }
            if (configured) {
                expect(configManagerMethods.onDidChangeConfig.mock.results[0].value?.dispose).toHaveBeenCalledOnce();
            } else {
                expect(configManagerMethods.onDidChangeConfig).not.toHaveBeenCalled();
            }
            if (scenario === 'disposed during startup' || scenario === 'late authorization' || scenario === 'settings changed during startup') {
                expect(previewBackend.onStopped).not.toHaveBeenCalled();
                expect(editor.window.showErrorMessage).not.toHaveBeenCalled();
            } else {
                expect(unsubscribe).toHaveBeenCalledOnce();
                expect(unsubscribeStopped).toHaveBeenCalledOnce();
            }
        },
    );

    it.each(['html', 'analysis', 'csv', 'tsv', 'cancel'])('routes %s reports through a full capture and preserves presentation-only selection', async format => {
        const extension = await import('../../src/extension');
        const editor = await import('vscode');
        const root = os.tmpdir(), filePath = path.join(root, 'recording.0.sds');
        let onDispose: (() => void) | undefined;
        const panel = { webview: { html: '', cspSource: 'https://webview.invalid', options: {}, asWebviewUri: () => 'https://webview.invalid/assets' },
            onDidDispose: (listener: () => void) => { onDispose = listener; return { dispose: vi.fn() }; }, dispose: () => onDispose?.() };
        previewBackend.openView.mockResolvedValue({ url: 'ws://127.0.0.1:12345/viewer', token: 'report-token', sourceId: 'recording' });
        previewBackend.onViewEvent.mockReturnValue({ dispose: vi.fn() });
        previewBackend.onStopped.mockReturnValue({ dispose: vi.fn() });
        const capture = { streams: [{ id: 'sds' }] };
        previewBackend.call.mockResolvedValue(capture);
        writePreviewReport.mockResolvedValue(path.join(root, 'report.html'));
        const output = path.join(root, format === 'csv' || format === 'tsv' ? 'report.' + format : 'report.html');
        vi.mocked(editor.window.showSaveDialog).mockResolvedValue({ ...editor.Uri.file(output), scheme: 'file' });
        vi.mocked(editor.window.showInputBox).mockResolvedValue(format === 'cancel' ? undefined : 'Local evidence E1');
        extension.activate({ subscriptions: [], extensionPath: root, extensionUri: { fsPath: root } } as never);
        try {
            const serializer = registerWebviewPanelSerializerMock.mock.calls.find(([id]) => id === 'arm-sds.systemAnalyzerPreview')![1];
            await serializer.deserializeWebviewPanel(panel as unknown as vscode.WebviewPanel, { version: 1, filePath });
            const state = { format: format === 'cancel' ? 'analysis' : format, streamIds: [], signalIds: [], start: 12, end: 13 };
            await previewBackend.onViewEvent.mock.calls[0][1]('export', state);
            if (format === 'cancel') {
                expect(previewBackend.call).not.toHaveBeenCalled();
                expect(writePreviewReport).not.toHaveBeenCalled();
            } else {
                expect(previewBackend.call).toHaveBeenCalledWith('exportCapture', {}, 'report-token', { signal: expect.any(AbortSignal) });
                if (format === 'csv' || format === 'tsv') {
                    expect(writePreviewTable).toHaveBeenCalledWith(root, output, capture, format, state, [filePath], expect.any(AbortSignal));
                    expect(writePreviewReport).not.toHaveBeenCalled();
                } else {
                    expect(writePreviewReport).toHaveBeenCalledWith(root, output, capture,
                        expect.objectContaining({ state, modules: [], ...(format === 'analysis' ? { narrative: 'Local evidence E1' } : {}) }));
                }
                expect(editor.window.showInputBox).toHaveBeenCalledTimes(format === 'analysis' ? 1 : 0);
            }
        } finally { await extension.deactivate(); }
        expect(previewBackend.dispose).toHaveBeenCalledOnce();
    });

    it('retains mounted custom modules in reports after unregistration and omits them from later viewers', async () => {
        const extension = await import('../../src/extension');
        const editor = await import('vscode');
        const root = os.tmpdir(), filePath = path.join(root, 'custom.0.sds'), output = path.join(root, 'custom.html');
        const source = 'registerView({version: 1, id: "module-lifetime-marker", label: "Test module", placement: "signal", match: () => true, draw: () => {}});';
        const makePanel = () => {
            let onDispose: (() => void) | undefined;
            return { webview: { html: '', cspSource: 'https://webview.invalid', options: {}, asWebviewUri: () => 'https://webview.invalid/assets' },
                onDidDispose: (listener: () => void) => { onDispose = listener; return { dispose: vi.fn() }; }, dispose: () => onDispose?.() };
        };
        const first = makePanel(), later = makePanel();
        createWebviewPanelMock.mockReturnValueOnce(first).mockReturnValueOnce(later);
        previewBackend.openView.mockResolvedValue({ url: 'ws://127.0.0.1:12345/viewer', token: 'module-token', sourceId: 'custom' });
        previewBackend.onViewEvent.mockReturnValue({ dispose: vi.fn() });
        previewBackend.onStopped.mockReturnValue({ dispose: vi.fn() });
        const capture = { streams: [{ id: 'sds' }] };
        previewBackend.call.mockResolvedValue(capture);
        writePreviewReport.mockResolvedValue(output);
        vi.mocked(editor.window.showSaveDialog).mockResolvedValue({ ...editor.Uri.file(output), scheme: 'file' });
        configManagerMethods.getConfigFile.mockReturnValue(undefined);
        const api = extension.activate({ subscriptions: [], extensionPath: root, extensionUri: { fsPath: root } } as never);
        expect(api.createReport).toBeTypeOf('function');
        const registration = api.registerViewModule('lifetime-test', source);
        try {
            const open = registerCommandMock.mock.calls.find(([id]) => id === 'arm-sds.openSystemAnalyzerPreview')![1];
            await open(filePath);
            expect(first.webview.html).toContain(source);
            registration.dispose();
            expect(first.webview.html).toContain(source);
            await open(path.join(root, 'custom.1.sds'));
            expect(later.webview.html).not.toContain(source);
            const state = { format: 'html', streamIds: [], signalIds: [] };
            await previewBackend.onViewEvent.mock.calls[0][1]('export', state);
            expect(writePreviewReport).toHaveBeenCalledWith(root, output, capture,
                expect.objectContaining({ state, modules: [source], signal: expect.any(AbortSignal) }));
            expect(editor.window.showOpenDialog).not.toHaveBeenCalled();
            expect(editor.window.showErrorMessage).not.toHaveBeenCalled();
        } finally { await extension.deactivate(); }
        expect(previewBackend.dispose).toHaveBeenCalledTimes(2);
    });

    it.each(['http://127.0.0.1:54321/viewer', 'https://tunnel.invalid/viewer?access=secret', 'failed', 'disposed'])(
        'resolves a fresh remote preview endpoint: %s', async endpoint => {
            const extension = await import('../../src/extension');
            const editor = await import('vscode');
            const root = os.tmpdir();
            const filePath = path.join(root, 'remote.sds');
            let onDispose: (() => void) | undefined;
            const panel = {
                webview: { html: '', cspSource: 'https://webview.invalid', options: {}, asWebviewUri: () => 'https://webview.invalid/assets' },
                onDidDispose: (listener: () => void) => { onDispose = listener; return { dispose: vi.fn() }; },
                dispose: vi.fn(() => onDispose?.()),
            };
            mockEnv.remoteName = 'ssh-remote';
            mockEnv.asExternalUri.mockImplementation(async () => {
                if (endpoint === 'failed') { throw new Error('Do not disclose access=secret'); }
                if (endpoint === 'disposed') { panel.dispose(); }
                return { toString: () => endpoint };
            });
            previewBackend.openView.mockResolvedValue({ url: 'ws://127.0.0.1:12345/viewer', token: 'session-secret', sourceId: 'remote' });
            previewBackend.onViewEvent.mockReturnValue({ dispose: vi.fn() });
            previewBackend.onStopped.mockReturnValue({ dispose: vi.fn() });
            createWebviewPanelMock.mockReturnValue(panel);
            vi.mocked(editor.window.showOpenDialog).mockResolvedValueOnce([{ ...editor.Uri.file(filePath), scheme: 'vscode-remote' }]);
            extension.activate({ subscriptions: [], extensionPath: root, extensionUri: { fsPath: root } } as never);
            try {
                const open = registerCommandMock.mock.calls.find(([id]) => id === 'arm-sds.openSystemAnalyzerPreview')?.[1];
                await open?.();
                expect(mockEnv.asExternalUri).toHaveBeenCalledTimes(1);
                expect(mockEnv.asExternalUri.mock.calls[0][0].toString()).toBe('http://127.0.0.1:12345/viewer');
                if (endpoint === 'failed' || endpoint === 'disposed') {
                    expect(panel.webview.html).toBe('');
                    expect(panel.dispose).toHaveBeenCalledOnce();
                    if (endpoint === 'failed') {
                        expect(editor.window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('Could not open SDS Data View: Could not forward the backend endpoint.'));
                        expect(JSON.stringify(vi.mocked(editor.window.showErrorMessage).mock.calls)).not.toContain('access=secret');
                    }
                } else {
                    const websocket = endpoint.replace(/^http/, 'ws');
                    expect(panel.webview.html).toContain(JSON.stringify(websocket));
                    const state = panel.webview.html.match(/setState\((.*)\);/)?.[1];
                    expect(JSON.parse(state!)).toEqual({ version: 1, filePath });
                    expect(panel.webview.html).toContain(`connect-src ${websocket.split('?')[0]};`);
                    expect(editor.window.showErrorMessage).not.toHaveBeenCalled();
                }
            } finally {
                mockEnv.remoteName = undefined;
                await extension.deactivate();
            }
            expect(previewBackend.dispose).toHaveBeenCalledOnce();
        },
    );

    it.each(['browser host', 'non-file selection'])('rejects a preview command on %s before creating a backend', async scenario => {
        const extension = await import('../../src/extension');
        const editor = await import('vscode');
        const root = os.tmpdir();
        extension.activate({ subscriptions: [], extensionPath: root, extensionUri: { fsPath: root } } as never);
        const open = registerCommandMock.mock.calls.find(([id]) => id === 'arm-sds.openSystemAnalyzerPreview')?.[1];
        if (!open) { throw new Error('Expected a preview command'); }
        const picker = vi.mocked(editor.window.showOpenDialog);
        if (scenario === 'browser host') {
            mockEnv.uiKind = 2;
        } else {
            picker.mockResolvedValueOnce([{ ...editor.Uri.file(path.join(root, 'recording.sds')), scheme: 'untitled' }]);
        }
        try {
            await open();
            expect(picker).toHaveBeenCalledTimes(scenario === 'browser host' ? 0 : 1);
            expect(createPreviewBackend).not.toHaveBeenCalled();
            expect(editor.window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining(scenario === 'browser host'
                ? 'requires desktop VS Code' : 'Select an SDS recording on the extension host'));
        } finally {
            mockEnv.uiKind = 1;
            await extension.deactivate();
        }
    });

    it('registers the explorer provider for disposal on deactivation', async () => {
        const extension = await import('../../src/extension');

        const context = {
            subscriptions: [] as Array<{ dispose?: () => void }>,
            extensionPath: 'c:/workspace/ext',
            extensionUri: { fsPath: 'c:/workspace/ext' },
        };

        extension.activate(context as never);

        expect(context.subscriptions.some((subscription) => subscription.dispose === explorerProviderMethods.dispose)).toBe(true);
    });

    it('registers contributed commands in activation flow', async () => {
        const extension = await import('../../src/extension');
        const context = {
            subscriptions: [] as Array<{ dispose?: () => void }>,
            extensionPath: 'c:/workspace/ext',
            extensionUri: { fsPath: 'c:/workspace/ext' },
        };

        extension.activate(context as never);

        expect(registerCommandMock).toHaveBeenCalledWith(
            'arm-sds.sdsinterface.disconnect',
            expect.any(Function),
        );
        expect(registerCommandMock).toHaveBeenCalledWith(
            'arm-sds.sds.closeConfig',
            expect.any(Function),
        );
        expect(registerCommandMock).toHaveBeenCalledWith(
            'arm-sds.openGroupMetadata',
            expect.any(Function),
        );
        expect(registerCommandMock).toHaveBeenCalledWith('arm-sds.openSystemAnalyzerLivePreview', expect.any(Function));
    });

    it('prepends the SDSIO server directory to new terminal PATH environments', async () => {
        const extension = await import('../../src/extension');
        const extensionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-extension-'));
        const toolsDir = path.join(extensionPath, 'tools');
        const collection = {
            description: undefined as string | undefined,
            delete: vi.fn(),
            prepend: vi.fn(),
        };

        try {
            fs.mkdirSync(toolsDir, { recursive: true });
            fs.writeFileSync(path.join(toolsDir, 'sdsio-server.exe'), '');

            const context = {
                subscriptions: [] as Array<{ dispose?: () => void }>,
                extensionPath,
                extensionUri: { fsPath: extensionPath },
                environmentVariableCollection: collection,
            };

            extension.activate(context as never);

            const pathVariableName = Object.keys(process.env).find((variableName) => variableName.toLowerCase() === 'path') ?? (process.platform === 'win32' ? 'Path' : 'PATH');
            expect(collection.description).toBe('CMSIS SDS terminal environment');
            expect(collection.delete).toHaveBeenCalledWith('PATH');
            expect(collection.delete).toHaveBeenCalledWith('Path');
            expect(collection.prepend).toHaveBeenCalledWith(pathVariableName, `${toolsDir}${path.delimiter}`);
        } finally {
            fs.rmSync(extensionPath, { recursive: true, force: true });
        }
    });
});
