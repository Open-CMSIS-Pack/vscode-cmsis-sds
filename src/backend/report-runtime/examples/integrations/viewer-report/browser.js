'use strict';

const { tableRows } = require('./table');

const { capture, state, viewerOptions } = JSON.parse(document.getElementById('capture').textContent);
const workerBody = JSON.parse(document.getElementById('backend').textContent);
const workerUrl = URL.createObjectURL(new Blob([workerBody], { type: 'text/javascript' }));

class LocalConnection {
  constructor() {
    this.readyState = 1;
    this.worker = new Worker(workerUrl);
    this.worker.onmessage = (event) => this.onmessage?.(event);
    this.worker.onerror = (event) => this.onerror?.(event);
    this.worker.postMessage({ type: 'init', capture, signalIds: viewerOptions?.focused?.inputs });
  }

  send(message) {
    this.worker.postMessage(JSON.parse(message));
  }
  close() {
    this.readyState = 3;
    this.worker.terminate();
  }
}

function download(content, filename, type) {
  const url = URL.createObjectURL(new Blob(Array.isArray(content) ? content : [content], { type }));
  const a = document.createElement('a');
  a.download = filename;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportTable(message) {
  const { header, lines } = tableRows(capture, message);
  const parts = [header + '\r\n'];
  let batch = [];
  for (const row of lines) {
    batch.push(row);
    if (batch.length === 1024) {
      parts.push(batch.join('\r\n') + '\r\n');
      batch = [];
    }
  }
  if (batch.length) parts.push(batch.join('\r\n') + '\r\n');
  download(
    parts,
    'recording.' + message.format,
    message.format === 'tsv' ? 'text/tab-separated-values' : 'text/csv',
  );
}

let viewer;
function receive(message) {
  if (message.type === 'openSignal' || message.type === 'openMedia') {
    viewer.setStatus('Opening a separate window is unavailable in this offline report.');
    return;
  }
  if (message.type === 'export') {
    if (message.format === 'html') {
      const clean = document.documentElement.cloneNode(true);
      clean.querySelector('#viewer').replaceChildren();
      clean.querySelector('#capture').textContent = JSON.stringify({
        capture,
        state: message,
        viewerOptions: viewerOptions?.focused ? { ...viewerOptions, focused: undefined, viewState: undefined } : viewerOptions,
      }).replace(/</g, '\\u003c');
      download('<!doctype html>' + clean.outerHTML, 'recording.html', 'text/html');
    } else if (message.format === 'csv' || message.format === 'tsv') exportTable(message);
  }
}

viewer = ViewerUI.mount(document.getElementById('viewer'), {
  title: viewerOptions?.title || 'SDS Viewer',
  presentation: viewerOptions?.presentation, fitScope: 'displayed', blockLayout: true, rulerPosition: 'top', statusBar: false, zoomAnchor: 'center', minimumSidebarWidth: 80,
  profile: viewerOptions?.profile || 'sds',
  focused: viewerOptions?.focused, viewState: viewerOptions?.viewState,
  sourceId: capture.catalogue?.sourceId || 'report',
  transport: () => new LocalConnection(),
  onAction: receive,
  readOnly: true,
  onReady(view) {
    view.restoreSelection(state).catch((error) => view.setStatus(error.message));
    if (Number.isFinite(state?.start) && Number.isFinite(state?.end) && state.end > state.start)
      view.navigate(state.start, state.end - state.start);
    if (Number.isFinite(state?.cursor)) view.setMarker(state.cursor);
  },
});
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-evidence-time]');
  if (target) viewer.setMarker(Number(target.dataset.evidenceTime), true);
});
window.addEventListener(
  'pagehide',
  () => {
    viewer.dispose();
    URL.revokeObjectURL(workerUrl);
  },
  { once: true },
);
