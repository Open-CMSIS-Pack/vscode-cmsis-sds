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
import { describe, expect, it } from 'vitest';
import { localViewerEndpoint, forwardedViewerEndpoint } from '../../src/viewer/systemAnalyzerEndpoint';
import { buildSystemAnalyzerHtml } from '../../src/viewer/systemAnalyzerHtml';

describe('System Analyzer endpoint boundary', () => {
    it.each(['ws://localhost:1234/viewer', 'wss://remote.invalid/viewer', 'ws://127.0.0.1:1234/viewer?token=secret',
        'ws://user:secret@127.0.0.1:1234/viewer', 'ws://127.0.0.1:1234/other'])(
        'rejects noncanonical worker endpoints: %s', endpoint => {
            expect(() => localViewerEndpoint(endpoint)).toThrow('SDS Data View');
        },
    );
    it.each(['https://remote.invalid/viewer', 'ws://remote.invalid/viewer', 'wss://user:secret@remote.invalid/viewer',
        'wss://remote.invalid/viewer#secret', 'wss://remote.invalid/*', 'wss://remote.invalid/;evil'])(
        'rejects unsafe forwarded endpoints: %s', endpoint => {
            expect(() => forwardedViewerEndpoint(endpoint)).toThrow('SDS Data View');
        },
    );
    it.each(['ws://localhost:54321/viewer', 'ws://[::1]:54321/viewer', 'wss://tunnel.invalid/prefix/viewer?access=secret'])(
        'scopes CSP to the forwarded path and keeps credentials out of restore state: %s', endpoint => {
            const state = { version: 1 as const, filePath: '/recording.sds' };
            const html = buildSystemAnalyzerHtml({ url: 'ws://127.0.0.1:1234/viewer', token: 'binding-secret', sourceId: 'source' },
                'https://assets.invalid', 'https://webview.invalid', state, endpoint);
            const url = new URL(endpoint);
            expect(html).toContain(`connect-src ${url.origin}${url.pathname};`);
            expect(html).toContain(JSON.stringify(endpoint));
            expect(html).toContain(`setState(${JSON.stringify(state)})`);
            expect(html.match(/content="default-src[^"]*/)?.[0]).not.toContain('secret');
            expect(html).not.toContain('connect-src *');
            expect(html).toContain('"readOnly":true');
            for (const unsupported of ['mediaPresentation', 'focusPresentation', 'hostActions', 'exportFormats', 'followLivePlayback']) {
                expect(html).not.toContain(unsupported);
            }
        },
    );
});
