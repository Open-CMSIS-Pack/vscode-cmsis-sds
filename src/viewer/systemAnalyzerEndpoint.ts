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

export function localViewerEndpoint(value: string): URL {
    const endpoint = new URL(value);
    if (endpoint.protocol !== 'ws:' || endpoint.hostname !== '127.0.0.1' || !endpoint.port ||
        endpoint.pathname !== '/viewer' || endpoint.href !== `ws://127.0.0.1:${endpoint.port}/viewer`) {
        throw new Error('The SDS Data View endpoint must use an IPv4 loopback address.');
    }
    return endpoint;
}

/** Only host-resolved tunnel URLs may enter this boundary; never use a webview-supplied URL. */
export function forwardedViewerEndpoint(value: string): URL {
    const endpoint = new URL(value);
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname);
    if ((endpoint.protocol !== 'wss:' && !(endpoint.protocol === 'ws:' && loopback)) ||
        endpoint.username || endpoint.password || endpoint.hash || !endpoint.hostname ||
        /[;\s*]/.test(endpoint.href)) {
        throw new Error('Unsupported forwarded endpoint for the SDS Data View.');
    }
    return endpoint;
}
