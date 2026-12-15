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

// Adapted from CMSIS-SystemAnalyzer (Apache-2.0); see TPIP.md for upstream attribution.
// Local modifications generated with AI.

'use strict';

const { viewScripts } = require('../view-modules');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { tableRows } = require('./table');

const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[<>&"']/g,
    (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[ch],
  );
const scriptJson = (value) =>
  JSON.stringify(value, (_, item) => (typeof item === 'bigint' ? item.toString() : item))
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

/** Produces source-derived evidence which an agent can cite without sending recordings to a model. */
function evidence(capture) {
  const rows = [];
  const infoOnly = new Set((capture.catalogue?.signals || []).filter(signal => signal.infoOnly).map(signal => signal.id));
  for (const stream of capture.streams) {
    for (const signal of stream.signals || []) {
      if (signal.infoOnly || infoOnly.has(signal.id)) continue;
      let minimum,
        maximum,
        count = 0;
      for (const point of signal.samples || []) {
        if (!Number.isFinite(point.value)) continue;
        if (!minimum || point.value < minimum.value) minimum = point;
        if (!maximum || point.value > maximum.value) maximum = point;
        count++;
      }
      if (count)
        rows.push({
          id: 'E' + (rows.length + 1),
          stream: stream.label,
          signal: signal.label,
          signalId: signal.id,
          unit: signal.unit || '',
          count,
          minimum,
          maximum,
        });
    }
  }
  return {
    recording: capture.label,
    unit: capture.unit || 'ns',
    start: capture.start,
    end: capture.end,
    evidence: rows,
  };
}

function reportArticle(summary, narrative, sourceReferences = []) {
  if (!narrative) return '';
  const entries = summary.evidence
    .map((row) => {
      const cell = (point) =>
        `<button type="button" data-evidence-time="${Number(point.time)}">${escapeHtml(point.value)} ${escapeHtml(row.unit)}</button>`;
      return `<tr id="${row.id}"><td>${row.id}</td><td>${escapeHtml(row.stream)} · ${escapeHtml(row.signal)}</td><td>${row.count}</td><td>${cell(row.minimum)}</td><td>${cell(row.maximum)}</td></tr>`;
    })
    .join('');
  const referenceIds = new Set(summary.evidence.map((row) => row.id));
  const snippets = sourceReferences
    .map(({ file, line, excerpt }, index) => {
      if (!file || !Number.isSafeInteger(line) || line < 1 || typeof excerpt !== 'string')
        throw new Error('A report source reference requires a file, a positive line number and an excerpt.');
      const id = 'S' + (index + 1);
      referenceIds.add(id);
      return `<figure id="${id}"><figcaption>${id} · ${escapeHtml(file)}:${line}</figcaption><pre><code>${escapeHtml(excerpt)}</code></pre></figure>`;
    })
    .join('');
  const text = escapeHtml(narrative).replace(/\b[ES][1-9]\d*\b/g, (id) =>
    referenceIds.has(id) ? `<a href="#${id}">${id}</a>` : id,
  );
  return `<details id="analysis" open><summary>Recording analysis</summary><article><p>${text}</p><table><thead><tr><th>Evidence</th><th>Signal</th><th>Samples</th><th>Minimum</th><th>Maximum</th></tr></thead><tbody>${entries}</tbody></table>${snippets}</article></details>`;
}

async function writeHtml(destination, assets, capture, options = {}) {
  const [css, ui, worker, launcher, fontCss, font] = await Promise.all([
    fs.readFile(path.join(assets, 'viewer.css'), 'utf8'),
    fs.readFile(path.join(assets, 'viewer.js'), 'utf8'),
    fs.readFile(path.join(assets, 'offline-worker.js'), 'utf8'),
    fs.readFile(path.join(assets, 'report-browser.js'), 'utf8'),
    fs.readFile(path.join(assets, 'codicons/codicon.css'), 'utf8'),
    fs.readFile(path.join(assets, 'codicons/codicon.ttf')),
  ]);
  const icons = fontCss.replace(
    /url\([^)]*codicon\.ttf[^)]*\)/g,
    'url(data:font/ttf;base64,' + font.toString('base64') + ')',
  );
  const viewerOptions = options.viewerOptions || { title: 'SDS Viewer', profile: 'sds' };
  const title = viewerOptions.title + ' · ' + capture.label;
  const article = options.narrative
    ? reportArticle(evidence(capture), options.narrative, options.sourceReferences)
    : '';
  const prefix = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; worker-src blob:; connect-src 'none'"><title>${escapeHtml(title)}</title><style>${icons}\n${css}\nhtml,body{height:100%;margin:0}body{display:flex;flex-direction:column;background:#1e1e1e;color:#eee;font-family:system-ui,sans-serif}#viewer{min-height:0;flex:1}#analysis{max-height:40vh;overflow:auto;padding:.6rem 1rem}#analysis p{white-space:pre-line}#analysis td,#analysis th{padding:.25em .7em;text-align:left}#analysis a{color:#77baff}</style></head><body>${article}<main id="viewer"></main><script type="application/json" id="capture">`;
  const suffix = `</script><script type="application/json" id="backend">${scriptJson(worker)}</script><script>${ui.replace(/<\/script/gi, '<\\/script')}</script>${viewScripts(options.modules)}<script>${launcher.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
  async function* page() {
    yield prefix;
    yield '{"viewerOptions":' +
      scriptJson(viewerOptions) +
      ',"state":' +
      scriptJson(options.state || {}) +
      ',"capture":';
    yield* writeCapture(capture);
    yield '}' + suffix;
  }
  await atomicWrite(destination, page(), options.signal);
}

// Serialize large sample arrays in batches; one image block may carry a complete original frame.
function* writeCapture(capture) {
  const members = (object) => {
    const json = scriptJson(object);
    return json === '{}' ? '{' : json.slice(0, -1) + ',';
  };
  const { streams, ...metadata } = capture;
  yield members(metadata) + '"streams":[';
  for (const [i, stream] of streams.entries()) {
    const { signals = [], blocks = [], ...info } = stream;
    yield (i ? ',' : '') + members(info) + '"signals":[';
    for (const [j, signal] of signals.entries()) {
      const { samples = [], ...fields } = signal;
      yield (j ? ',' : '') + members(fields) + '"samples":[';
      for (let k = 0; k < samples.length; k += 4096)
        yield (k ? ',' : '') + scriptJson(samples.slice(k, k + 4096)).slice(1, -1);
      yield ']}';
    }
    yield '],"blocks":[';
    for (const [j, block] of blocks.entries()) yield (j ? ',' : '') + scriptJson(block);
    yield ']}';
  }
  yield ']}';
}

async function atomicWrite(destination, data, signal) {
  const temporary = path.join(path.dirname(destination), '.sds-viewer-' + randomUUID() + '.tmp');
  try {
    await fs.writeFile(temporary, data, { flag: 'wx', signal });
    signal?.throwIfAborted();
    await fs.rename(temporary, destination);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

function table(capture, options) {
  const { header, lines } = tableRows(capture, options);
  return [header, ...lines].join('\r\n') + '\r\n';
}

async function writeTables(destination, capture, options, signal) {
  signal?.throwIfAborted();
  const maxRows = options.maxRows ?? Infinity;
  if (maxRows !== Infinity && (!Number.isSafeInteger(maxRows) || maxRows < 1))
    throw new Error('Invalid export row limit.');
  const { header, lines } = tableRows(capture, options);
  let current = lines.next();
  async function* partContent() {
    yield header + '\r\n';
    let batch = [];
    for (let count = 0; !current.done && count < maxRows; count++) {
      batch.push(current.value);
      current = lines.next();
      if (batch.length === 1024) {
        signal?.throwIfAborted();
        yield batch.join('\r\n') + '\r\n';
        batch = [];
      }
    }
    if (batch.length) yield batch.join('\r\n') + '\r\n';
  }
  if (maxRows === Infinity) return atomicWrite(destination, partContent(), signal);
  const parsed = path.parse(destination);
  const created = [];
  try {
    do {
      signal?.throwIfAborted();
      const part = String(created.length + 1).padStart(3, '0');
      const output = path.join(parsed.dir, parsed.name + '.' + part + parsed.ext);
      const handle = await fs.open(output, 'wx');
      created.push(output);
      try {
        await handle.writeFile(partContent(), { signal });
      } finally {
        await handle.close();
      }
    } while (!current.done);
    signal?.throwIfAborted();
  } catch (error) {
    await Promise.all(created.map((file) => fs.rm(file, { force: true })));
    throw error;
  }
}

module.exports = { atomicWrite, writeHtml, writeTables, table, evidence };
