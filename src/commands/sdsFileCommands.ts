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

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as vscode from 'vscode';

import { SdsExplorerProvider, SdsTreeItem } from '../providers/sdsExplorerProvider';
import type { SdsioConfigManager } from '../controller/sdsioConfigManager';
import { decodeAllRecords, exportToCsv, parseMetadataFile, parseSdsFile, SDS_METADATA_EXTENSION } from '../sds';
import { SDS_FILE_MATCHER } from '../sds/fileNames';
import { sdsMetadataCandidates } from '../sds/metadataPaths';
import { sdsProjectSourceOptions } from '../backend/sdsSourceOptions';

export interface RegisterSdsFileCommandsArgs {
    context: vscode.ExtensionContext;
    explorerProvider: SdsExplorerProvider;
    configManager: SdsioConfigManager;
}

export function registerSdsFileCommands(args: RegisterSdsFileCommandsArgs): void {
    const { context, explorerProvider, configManager } = args;

    function metadataPathFor(filePath: string): string | undefined {
        const project = sdsProjectSourceOptions(filePath, configManager.getConfig(), configManager.getConfigFile());
        const candidates = sdsMetadataCandidates(filePath, SDS_METADATA_EXTENSION, project);
        // Match System Analyzer's lookup order. New metadata goes in the preferred location.
        return candidates.find(candidate => fs.lstatSync(candidate, { throwIfNoEntry: false }) !== undefined) ?? candidates[0];
    }

    // Open Viewer
    context.subscriptions.push(
        vscode.commands.registerCommand('arm-sds.openViewer', async (arg?: SdsTreeItem | vscode.Uri | string) => {
            try {
                let filePath = resolveSdsPath(arg);
                if (!filePath) {
                    const fp = await selectSdsFile();
                    if (!fp) { return; }
                    filePath = fp;
                }
                await vscode.commands.executeCommand('arm-sds.openSystemAnalyzerPreview', filePath);
            } catch (err) {
                vscode.window.showErrorMessage(`Could not open SDS Data View: ${err instanceof Error ? err.message : String(err)}`);
            }
        })
    );

    // Create / Edit Metadata
    context.subscriptions.push(
        vscode.commands.registerCommand('arm-sds.createMetadata', async (arg?: SdsTreeItem | vscode.Uri | string) => {
            try {
                let filePath = resolveSdsPath(arg);
                if (!filePath) {
                    const fp = await selectSdsFile();
                    if (!fp) { return; }
                    filePath = fp;
                }
                const metaPath = metadataPathFor(filePath);
                if (!metaPath) {
                    vscode.window.showErrorMessage('Could not determine metadata file path.');
                    return;
                }
                const streamName = path.basename(filePath).replace(SDS_FILE_MATCHER, '$1');

                const template = [
                    'sds:',
                    `  name: ${streamName}`,
                    '  description: \'\'',
                    '  sample-frequency: 100',
                    '  content:',
                    '    - value: channel1',
                    '      type: float',
                    '      unit: \'\'',
                ].join('\n') + '\n';
                try {
                    if (path.dirname(metaPath) !== path.dirname(filePath)) {
                        fs.mkdirSync(path.dirname(metaPath), { recursive: true });
                    }
                    fs.writeFileSync(metaPath, template, { encoding: 'utf-8', flag: 'wx' });
                } catch (err) {
                    if (!isFileExistsError(err)) {
                        throw err;
                    }
                }
                const doc = await vscode.workspace.openTextDocument(metaPath);
                await vscode.window.showTextDocument(doc);
            } catch (err) {
                vscode.window.showErrorMessage(`Failed to create metadata: ${err instanceof Error ? err.message : String(err)}`);
            }
        })
    );

    // Open group metadata
    context.subscriptions.push(
        vscode.commands.registerCommand('arm-sds.openGroupMetadata', async (arg?: SdsTreeItem | vscode.Uri | string) => {
            try {
                const metadataPath = resolveSdsPath(arg);
                if (!metadataPath) {
                    vscode.window.showErrorMessage('No metadata file found for this SDS group.');
                    return;
                }
                if (!fs.existsSync(metadataPath)) {
                    vscode.window.showErrorMessage(`Metadata file not found: ${metadataPath}`);
                    return;
                }

                const doc = await vscode.workspace.openTextDocument(metadataPath);
                await vscode.window.showTextDocument(doc);
            } catch (err) {
                vscode.window.showErrorMessage(`Failed to open metadata: ${err instanceof Error ? err.message : String(err)}`);
            }
        })
    );

    // Export CSV
    context.subscriptions.push(
        vscode.commands.registerCommand('arm-sds.exportCsv', async (arg?: SdsTreeItem | vscode.Uri | string) => {
            try {
                const filePath = resolveSdsPath(arg) || await selectSdsFile();
                if (!filePath) { return; }
                await doExportCsv(filePath, metadataPathFor(filePath));
            } catch (err) {
                vscode.window.showErrorMessage(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
            }
        })
    );

    // Delete File
    context.subscriptions.push(
        vscode.commands.registerCommand('arm-sds.deleteFile', async (item: SdsTreeItem) => {
            if (!item?.filePath) { return; }

            const confirm = await vscode.window.showWarningMessage(
                `Delete ${path.basename(item.filePath)}?`,
                { modal: true },
                'Delete'
            );

            if (confirm === 'Delete') {
                try {
                    await fs.promises.unlink(item.filePath);
                    explorerProvider.refreshFiles();
                    vscode.window.showInformationMessage(`Deleted ${path.basename(item.filePath)}`);
                } catch (err) {
                    vscode.window.showErrorMessage(`Failed to delete: ${err instanceof Error ? err.message : String(err)}`);
                }
            }
        })
    );

    // ── Media Viewer (image/audio/video) ──────────────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('arm-sds.openMediaViewer', async (arg?: SdsTreeItem | vscode.Uri | string) => {
            try {
                let filePath = resolveSdsPath(arg);
                if (!filePath) {
                    const fp = await selectSdsFile();
                    if (!fp) { return; }
                    filePath = fp;
                }
                await vscode.commands.executeCommand('arm-sds.openSystemAnalyzerPreview', filePath);
            } catch (err) {
                vscode.window.showErrorMessage(`Could not open SDS Data View: ${err instanceof Error ? err.message : String(err)}`);
            }
        })
    );

    // ── Quick Open SDS File ─────────────────────────────────────
    context.subscriptions.push(
        vscode.commands.registerCommand('arm-sds.quickOpen', async () => {
            try {
                const sdsFiles = await vscode.workspace.findFiles('**/*.sds', '**/node_modules/**');
                if (sdsFiles.length === 0) {
                    vscode.window.showInformationMessage('No SDS files found in workspace.');
                    return;
                }

                const items = sdsFiles.map(u => {
                    const rel = vscode.workspace.asRelativePath(u);
                    return { label: '$(graph-line) ' + path.basename(u.fsPath), description: rel, uri: u };
                });

                const pick = await vscode.window.showQuickPick(items, {
                    placeHolder: 'Select an SDS file to open',
                    matchOnDescription: true,
                });
                if (pick) {
                    await vscode.commands.executeCommand('arm-sds.openSystemAnalyzerPreview', pick.uri.fsPath);
                }
            } catch (err) {
                vscode.window.showErrorMessage(`Quick open failed: ${err instanceof Error ? err.message : String(err)}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('arm-sds.sdsCheck', (arg?: SdsTreeItem | vscode.Uri | string) => {
            if (!arg) {
                void vscode.window.showErrorMessage('No SDS file selected for sds-check.');
                return;
            }
            const filePath = arg instanceof SdsTreeItem ? arg.filePath : (arg instanceof vscode.Uri ? arg.fsPath : arg);
            if (!filePath || !fs.existsSync(filePath)) {
                void vscode.window.showErrorMessage(`Selected SDS file does not exist: ${filePath}`);
                return;
            }
            const sdsCheck = path.join(context.extensionUri.fsPath, 'tools', os.platform() === 'win32' ? 'sds-check.exe' : 'sds-check');
            if (!fs.existsSync(sdsCheck)) {
                void vscode.window.showErrorMessage(`Bundled SDS Check executable not found: ${sdsCheck}. Reinstall the CMSIS SDS extension.`);
                return;
            }
            const task = new vscode.Task(
                { type: 'sds-check' },
                vscode.TaskScope.Global,
                'SDS Check',
                'SDS',
                new vscode.ProcessExecution(sdsCheck, ['-i', filePath]),
                []
            );
            task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.New };
            void vscode.tasks.executeTask(task).then(undefined, (err: unknown) => {
                void vscode.window.showErrorMessage(`Failed to run SDS Check: ${err instanceof Error ? err.message : String(err)}`);
            });
        })
    );
}

function resolveSdsPath(arg?: SdsTreeItem | vscode.Uri | string): string | undefined {
    if (!arg) { return undefined; }
    if (typeof arg === 'string') { return arg; }
    if (arg instanceof vscode.Uri) { return arg.fsPath; }
    if ('filePath' in arg) { return (arg as SdsTreeItem).filePath; }
    return undefined;
}

async function selectSdsFile(): Promise<string | undefined> {
    const uris = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: { 'SDS files': ['sds'] },
        title: 'Select SDS data file',
    });
    return uris?.[0]?.fsPath;
}

function isFileExistsError(err: unknown): boolean {
    return typeof err === 'object' && err !== null && 'code' in err && (err as NodeJS.ErrnoException).code === 'EEXIST';
}

async function doExportCsv(sdsPath: string, metaPath: string | undefined): Promise<void> {
    if (!metaPath || !fs.existsSync(metaPath)) {
        vscode.window.showErrorMessage('No metadata (.sds.yml) file found. Cannot decode data for CSV export.');
        return;
    }

    const csvUri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(sdsPath.replace(/\.sds$/, '.csv')),
        filters: { 'CSV files': ['csv'] },
        title: 'Export SDS to CSV',
    });
    if (!csvUri) { return; }

    try {
        const metadata = parseMetadataFile(metaPath, { sdsFilePath: sdsPath, inferMissingSampleFrequency: true });
        const parsed = parseSdsFile(sdsPath);
        const samples = decodeAllRecords(parsed, metadata);

        exportToCsv(samples, metadata.sds.content, csvUri.fsPath, true);
        vscode.window.showInformationMessage(
            `Exported ${samples.length} samples to ${path.basename(csvUri.fsPath)}`
        );
    } catch (err) {
        vscode.window.showErrorMessage(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
}
