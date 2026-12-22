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

import { randomBytes } from 'node:crypto';
import type { readPresentation } from './sdsPresentation';
import type { ViewerBinding } from '../backend/systemAnalyzer';
import { localViewerEndpoint, forwardedViewerEndpoint } from './systemAnalyzerEndpoint';
import { renderViewModuleScripts } from '../backend/viewModules';

function attribute(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function buildFrameHtml(src: string): string {
    const nonce = randomBytes(16).toString('hex');
    return `<!doctype html><html><head>
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'">
        <style nonce="${nonce}">
            body { margin: 0; padding: 0; overflow: auto; }
            body img { max-width: none; max-height: none; }
            body img:not([hidden]) { display: block; }
        </style>
        </head><body><img alt="Selected frame" src="${attribute(src)}">
        <script nonce="${nonce}">const frame = document.querySelector('img');
        addEventListener('message', ({data}) => {
            frame.hidden = !data.src;
            if (data.src) frame.src = data.src;
        });</script></body></html>`;
}

export interface SystemAnalyzerRestoreState {
    version: 1;
    filePath: string;
    configPath?: string;
    live?: true;
}

export function buildSystemAnalyzerHtml(binding: ViewerBinding, assetRoot: string, cspSource: string, state?: SystemAnalyzerRestoreState,
    forwardedEndpoint?: string, modules: readonly string[] = [], presentation?: ReturnType<typeof readPresentation>): string {
    const local = localViewerEndpoint(binding.url);
    const endpoint = forwardedEndpoint === undefined ? local : forwardedViewerEndpoint(forwardedEndpoint);
    const nonce = randomBytes(16).toString('base64');
    const mountOptions = JSON.stringify({
        endpoint: endpoint.href, sourceId: binding.sourceId, token: binding.token,
        presentation, fitScope: 'displayed', blockLayout: true, rulerPosition: 'top', statusBar: false, zoomAnchor: 'center', minimumSidebarWidth: 80,
        profile: 'sds', hostEvents: true, readOnly: true,
    }).replace(/</g, '\\u003c');
    const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src ${cspSource} 'unsafe-inline'; ` +
        `font-src ${cspSource}; img-src data: blob:; media-src blob:; connect-src ${endpoint.origin}${endpoint.pathname};`;
    const assets = attribute(assetRoot);
    const restore = state && JSON.stringify({ version: 1, filePath: state.filePath, configPath: state.configPath, live: state.live }).replace(/</g, '\\u003c');

    return /*html*/ `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="${attribute(csp)}">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>System Analyzer</title>
    <link rel="stylesheet" href="${assets}/viewer.css">
    <link rel="stylesheet" href="${assets}/codicons/codicon.css">
</head>
<body style="margin:0">
    <div id="viewer" style="height:100vh"></div>
    <script nonce="${nonce}" src="${assets}/viewer.js"></script>
    ${renderViewModuleScripts(modules, nonce)}
    <script nonce="${nonce}">
        const container = document.getElementById('viewer');
        try {
            const options = ${mountOptions};
            if (typeof acquireVsCodeApi === 'function') {
                const host = acquireVsCodeApi();
                ${restore ? `host.setState(${restore});` : ''}
                options.onBlockAction = event => host.postMessage(event);
            }
            const viewer = ViewerUI.mount(container, options);
            addEventListener('message', event => {
                if (event.data?.type === 'frameClosed') viewer.closeFrame?.(event.data.streamId);
                if (event.data?.type === 'presentation') viewer.setPresentation?.(event.data.value);
            });
            addEventListener('pagehide', () => viewer.dispose(), { once: true });
        } catch (error) {
            container.textContent = 'Could not start Timeline.';
            container.setAttribute('role', 'alert');
            throw error;
        }
    </script>
</body>
</html>`;
}
