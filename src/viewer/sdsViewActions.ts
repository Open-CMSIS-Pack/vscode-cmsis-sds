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

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import { ConfirmationRequired, createTagFile, editStream, readPresentation, streamFiles, type StreamEdit } from './sdsPresentation';
import { parseSdsRecordingName } from '../sds/fileNames';

let edits = Promise.resolve();

export function attachViewActions(panel: vscode.WebviewPanel, files: string[], config: string | undefined,
    currentConfig: () => string | undefined, report: (error: unknown) => void, warn: (message: string) => void) {
    const resources: vscode.Disposable[] = [];
    const members = streamFiles(files);
    const frames = new Map<string, vscode.WebviewPanel>();
    let disposed = false;

    async function showFrame(id: string, file: string, src: unknown, open: boolean) {
        if (src !== null && (typeof src !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(src))) { return; }
        const previous = frames.get(id);
        if (previous) {
            if (open) { previous.reveal(); }
            await previous.webview.postMessage({ src });
            return;
        }
        if (!open || !src || !panel.active) { return; }
        const command = 'workbench.action.moveEditorToNewWindow';
        if (!(await vscode.commands.getCommands(true)).includes(command)) { throw new Error('Floating editors require VS Code desktop support.'); }
        if (disposed || !panel.active || frames.has(id)) { return; }
        const child = vscode.window.createWebviewPanel('arm-sds.image', path.basename(file), vscode.ViewColumn.Beside,
            { enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true });
        frames.set(id, child);
        child.onDidDispose(() => {
            frames.delete(id);
            if (!disposed) { void panel.webview.postMessage({ type: 'frameClosed', streamId: id }); }
        });
        const nonce = randomBytes(16).toString('hex');
        child.webview.html = `<!doctype html><html><head>
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'nonce-${nonce}'">
            </head><body><img alt="Selected frame" src="${src}">
            <script nonce="${nonce}">const frame = document.querySelector('img');
            addEventListener('message', ({data}) => {
                frame.hidden = !data.src;
                if (data.src) frame.src = data.src;
            });</script></body></html>`;
        // Move only the new frame editor. Never move an editor the user switched to.
        try {
            if (!child.active) { throw new Error('Could not activate the image editor.'); }
            await vscode.commands.executeCommand(command);
        } catch (error) { child.dispose(); throw error; }
    }
    function presentation() {
        const text = config && fs.existsSync(config) ? fs.readFileSync(config, 'utf8') : undefined;
        return readPresentation(files, text);
    }
    function refresh() {
        if (disposed) { return; }
        try { void panel.webview.postMessage?.({ type: 'presentation', value: presentation() }); } catch (error) { report(error); }
    }

    async function save(name: string, change: StreamEdit) {
        if (disposed || !config || config !== currentConfig()) { return; }
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(config));
        if (doc.isDirty) { throw new Error('Save the open SDSIO configuration before changing selections.'); }
        const original = doc.getText();
        let replacement: string;
        try { replacement = editStream(original, name, change); } catch (error) {
            if (!(error instanceof ConfirmationRequired)) { throw error; }
            if (await vscode.window.showWarningMessage(error.message, { modal: true }, 'Remove') !== 'Remove') { return; }
            replacement = editStream(original, name, change, true);
        }
        if (disposed || currentConfig() !== config || replacement === original) { return; }
        if (doc.isDirty || doc.getText() !== original) { throw new Error('Configuration changed. Retry the selection.'); }
        const edit = new vscode.WorkspaceEdit();
        edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(original.length)), replacement);
        if (!await vscode.workspace.applyEdit(edit) || !await doc.save()) { throw new Error('Cannot save the SDSIO configuration.'); }
        refresh();
    }
    function enqueue(name: string, change: StreamEdit) {
        edits = edits.then(() => save(name, change)).catch(error => { report(error); refresh(); });
        return edits;
    }

    if (panel.webview.onDidReceiveMessage) {
        resources.push(panel.webview.onDidReceiveMessage(async message => {
            if (disposed || !message || typeof message !== 'object') { return; }
            if (message.type === 'warning' && typeof message.text === 'string') { warn(message.text); return; }
            const global = message.streamId === undefined;
            const file = global ? files[0] : members.get(message.streamId);
            if (!file) { return; }
            if (!global && (message.type === 'openFrame' || message.type === 'frame')) {
                try { await showFrame(message.streamId, file, message.src, message.type === 'openFrame'); } catch (error) { report(error); }
                return;
            }
            const name = parseSdsRecordingName(path.basename(file))?.streamName;
            if (!name) { return; }
            if (message.type === 'createTags') {
                try { await createTagFile(file, global); refresh(); } catch (error) { report(error); }
            } else if (!global && message.type === 'membership' && typeof message.member === 'boolean') {
                await enqueue(name, { member: message.member });
            } else if (!global && message.type === 'visibility' && typeof message.visible === 'boolean' &&
                (message.field === undefined || (typeof message.field === 'string' && message.field.length <= 1024))) {
                await enqueue(name, { visible: message.visible, field: message.field });
            }
        }));
        const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(path.dirname(files[0]), '*.sds-tag.yml'));
        resources.push(watcher, watcher.onDidChange(refresh), watcher.onDidCreate(refresh), watcher.onDidDelete(refresh));
    }
    return {
        presentation, refresh,
        hidden: () => Object.values(presentation().streams).flatMap(s => s.name && !s.visible ? [s.name] : []),
        restore: (name: string) => enqueue(name, { visible: true }),
        dispose() { disposed = true; frames.forEach(child => child.dispose()); resources.forEach(item => item.dispose()); },
    };
}
