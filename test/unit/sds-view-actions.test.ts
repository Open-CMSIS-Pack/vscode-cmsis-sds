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

import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { attachViewActions } from '../../src/viewer/sdsViewActions';

const host = vi.hoisted(() => ({
    command: vi.fn(), create: vi.fn(), open: vi.fn(), apply: vi.fn(), warning: vi.fn(),
}));
vi.mock('vscode', () => {
    const disposable = () => ({ dispose: vi.fn() });
    return {
        commands: { getCommands: async () => ['workbench.action.moveEditorToNewWindow'], executeCommand: host.command },
        workspace: { openTextDocument: host.open, applyEdit: host.apply, createFileSystemWatcher: () => ({
            onDidChange: disposable, onDidCreate: disposable, onDidDelete: disposable, dispose: vi.fn(),
        }) },
        Uri: { file: (file: string) => file }, RelativePattern: class {}, Range: class {},
        WorkspaceEdit: class { text = ''; replace(_uri: string, _range: unknown, text: string) { this.text = text; } },
        ViewColumn: { Beside: -2 }, window: { createWebviewPanel: host.create, showWarningMessage: host.warning },
    };
});
const cleanup: Array<() => void> = [];
afterEach(() => { cleanup.splice(0).reverse().forEach(fn => fn()); vi.clearAllMocks(); });

function session() {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-actions-'));
    cleanup.push(() => fs.rmSync(directory, { recursive: true, force: true }));
    const config = path.join(directory, 'project.sdsio.yml');
    fs.writeFileSync(config, 'sdsio:\n  streams:\n    - name: A\n      enabled: true\n');
    const configDoc = { isDirty: false, uri: config, getText: () => fs.readFileSync(config, 'utf8'),
        positionAt: (n: number) => n, save: async () => true };
    host.open.mockResolvedValue(configDoc);
    host.apply.mockImplementation(({ text }) => { fs.writeFileSync(config, text); return true; });
    const report = vi.fn(), postMessage = vi.fn();
    let send!: (message: unknown) => Promise<void>;
    const panel = { active: true, webview: { postMessage, onDidReceiveMessage: (listener: typeof send) => {
        send = listener; return { dispose: vi.fn() };
    } } } as unknown as vscode.WebviewPanel;
    const actions = attachViewActions(panel, [path.join(directory, 'A.1.sds')], config, () => config, report, vi.fn());
    cleanup.push(actions.dispose);
    return { send, report, actions, configDoc, postMessage };
}

describe('SDS Data view host actions', () => {
    it('saves only authorized selections and refuses to discard unsaved YAML', async () => {
        const { send, report, actions, configDoc } = session();
        const hide = { type: 'visibility', streamId: 'sds', visible: false };
        await send({ ...hide, streamId: '../other' });
        expect(host.open).not.toHaveBeenCalled();
        await send(hide);
        expect(actions.hidden()).toEqual(['A']);
        await actions.restore('A');
        expect(actions.hidden()).toEqual([]);
        await send({ type: 'membership', streamId: 'sds', member: false });
        expect(host.warning).toHaveBeenCalledOnce();
        expect(actions.presentation().streams.sds.member).toBe(true);
        configDoc.isDirty = true;
        await send(hide);
        expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Save') }));
        expect(host.apply).toHaveBeenCalledTimes(2);
    });

    it('moves only the selected frame into a separate editor and stops updates on close', async () => {
        const { send, postMessage } = session();
        const frame = { active: true, webview: { html: '', postMessage: vi.fn() }, onDidDispose: vi.fn() };
        host.create.mockReturnValue(frame);
        const open = { type: 'openFrame', streamId: 'sds', src: 'data:image/png;base64,AA==' };
        await send({ ...open, src: 'https://example.invalid' });
        expect(host.create).not.toHaveBeenCalled();
        await send(open);
        expect(host.command).toHaveBeenCalledWith('workbench.action.moveEditorToNewWindow');
        await send({ ...open, type: 'frame', src: null });
        expect(frame.webview.postMessage).toHaveBeenCalledWith({ src: null });
        frame.onDidDispose.mock.calls[0][0]();
        expect(postMessage).toHaveBeenCalledWith({ type: 'frameClosed', streamId: 'sds' });
        await send({ ...open, type: 'frame' });
        expect(host.create).toHaveBeenCalledOnce();
    });
});
