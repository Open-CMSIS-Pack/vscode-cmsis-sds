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

'use strict';
// generated with AI
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');

async function startExample(backendDirectory = path.resolve(__dirname, '../../out/system-analyzer/backend')) {
  const { BackendController } = require(path.join(backendDirectory, 'controller.js'));
  const controller = new BackendController({ adapterPath: path.join(__dirname, 'source.cjs') });
  const assets = new Map([
    ['/viewer.js', ['cmsis-timeline-ui/assets/viewer.js', 'text/javascript']],
    ['/viewer.css', ['cmsis-timeline-ui/assets/viewer.css', 'text/css']],
    ['/codicons/codicon.css', ['cmsis-timeline-ui/assets/codicons/codicon.css', 'text/css']],
    ['/codicons/codicon.ttf', ['cmsis-timeline-ui/assets/codicons/codicon.ttf', 'font/ttf']],
  ].map(([url, [name, type]]) => [url, { body: fs.readFileSync(require.resolve(name)), type }]));
  let server;
  try {
    const bindings = await Promise.all(['temperature', 'pressure'].map(id => controller.openView({ signalIds: [id] })));
    const nonce = randomBytes(16).toString('base64');
    const bootstrap = JSON.stringify(bindings).replace(/</g, '\\u003c');
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<title>System Analyzer embedding example</title>
<link rel="stylesheet" href="/viewer.css"><link rel="stylesheet" href="/codicons/codicon.css">
<style>body{margin:16px;font-family:system-ui}section{margin-bottom:20px}.viewer{height:320px;width:100%;border:1px solid #888}button{margin:8px}</style>
</head><body><h1>Two independent viewers</h1>
<p>Resize the browser, navigate each recording, or close either view independently.</p>
<section id="first"><h2>Temperature</h2><button type="button">Close temperature view</button><div class="viewer"></div></section>
<section id="second"><h2>Pressure</h2><button type="button">Close pressure view</button><div class="viewer"></div></section>
<script nonce="${nonce}" src="/viewer.js"></script><script nonce="${nonce}">
if (ViewerUI.GetApiVersion() !== 0x0100) throw new Error('Unsupported viewer API');
const bindings = ${bootstrap};
const viewers = Array.from(document.querySelectorAll('section'), (section, index) => {
  const binding = bindings[index];
  const viewer = ViewerUI.mount(section.querySelector('.viewer'), {
    endpoint: binding.url, sourceId: binding.sourceId, token: binding.token,
    availableActions: ['fit', 'prev', 'next'],
  });
  section.querySelector('button').addEventListener('click', async event => {
    event.currentTarget.disabled = true;
    viewer.dispose();
    const response = await fetch('/views/' + index, { method: 'DELETE', headers: { Authorization: 'Bearer ' + binding.token } });
    if (!response.ok) throw new Error('Could not release the viewer binding');
    section.querySelector('.viewer').replaceChildren();
    section.dataset.closed = 'true';
  }, { once: true });
  return viewer;
});
addEventListener('pagehide', () => viewers.forEach(viewer => viewer.dispose()), { once: true });
</script></body></html>`;
    server = createServer((request, response) => {
      void (async () => {
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        const asset = assets.get(request.url);
        if (request.method === 'GET' && asset) {
          response.setHeader('Content-Type', asset.type);
          response.end(asset.body);
        } else if (request.method === 'GET' && request.url === '/') {
          response.setHeader('Content-Type', 'text/html; charset=utf-8');
          response.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src data: blob:; connect-src 'self' ${bindings[0].url}; base-uri 'none'; frame-ancestors 'none'`);
          response.end(html);
        } else if (request.method === 'DELETE' && /^\/views\/[01]$/.test(request.url)) {
          const binding = bindings[Number(request.url.slice(-1))];
          if (request.headers.authorization !== 'Bearer ' + binding.token) {
            response.writeHead(403).end();
            return;
          }
          await controller.closeView(binding.token);
          response.writeHead(204).end();
        } else response.writeHead(404).end();
      })().catch(error => { response.writeHead(500).end(String(error.message)); });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}`;
    let closing;
    return { url, bindings, close() {
      return closing ??= (async () => {
        try {
          await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
            server.closeAllConnections();
          });
        } finally { await controller.dispose(); }
      })();
    } };
  } catch (error) {
    server?.close();
    server?.closeAllConnections();
    await controller.dispose();
    throw error;
  }
}

exports.startExample = startExample;
if (require.main === module) {
  startExample(process.argv[2] && path.resolve(process.argv[2])).then(example => {
    process.stdout.write(`Open ${example.url}\n`);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void example.close(); });
  }).catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
}
