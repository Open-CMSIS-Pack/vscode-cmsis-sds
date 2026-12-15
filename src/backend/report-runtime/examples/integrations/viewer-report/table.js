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

// Every numeric signal contains observations in source time order. Merge their cursors
// by time, retaining source order on ties and one pending observation per signal.
function tableRows(capture, options = {}) {
  const separator = options.format === 'tsv' ? '\t' : ',';
  const selected = options.signalIds && new Set(options.signalIds);
  const infoOnly = new Set((capture.catalogue?.signals || []).filter(signal => signal.infoOnly).map(signal => signal.id));
  const start = options.start ?? -Infinity,
    end = options.end ?? Infinity;
  const line = (fields) =>
    fields
      .map((field) => {
        const text = String(field ?? '');
        return text.includes(separator) || /["\r\n]/.test(text)
          ? '"' + text.replaceAll('"', '""') + '"'
          : text;
      })
      .join(separator);
  const header = line(['Wall clock (' + (capture.unit || 'ns') + ')', 'Stream', 'Signal', 'Value', 'Unit']);
  function* values() {
    const heap = [];
    for (const stream of capture.streams) {
      for (const signal of stream.signals || []) {
        if (signal.infoOnly || infoOnly.has(signal.id) || (selected && !selected.has(signal.id))) continue;
        const samples = signal.samples || [];
        let lo = 0,
          hi = samples.length;
        while (lo < hi) {
          const mid = Math.floor((lo + hi) / 2);
          if (samples[mid].time < start) lo = mid + 1;
          else hi = mid;
        }
        if (lo < samples.length && samples[lo].time <= end)
          heap.push({ stream, signal, index: lo, order: heap.length });
      }
    }
    const compare = (a, b) =>
      a.signal.samples[a.index].time - b.signal.samples[b.index].time || a.order - b.order;
    heap.sort(compare);
    while (heap.length) {
      const cursor = heap[0],
        point = cursor.signal.samples[cursor.index++];
      const value =
        typeof point.rawValue === 'string' && point.display === point.rawValue ? point.rawValue : point.value;
      yield line([point.time, cursor.stream.label, cursor.signal.label, value, cursor.signal.unit]);
      const next = cursor.signal.samples[cursor.index];
      if (!next || next.time > end) {
        const last = heap.pop();
        if (!heap.length) break;
        heap[0] = last;
      }
      let parent = 0;
      for (let left = 1; left < heap.length; left = 2 * parent + 1) {
        const right = left + 1;
        const child = right < heap.length && compare(heap[right], heap[left]) < 0 ? right : left;
        if (compare(heap[parent], heap[child]) <= 0) break;
        [heap[parent], heap[child]] = [heap[child], heap[parent]];
        parent = child;
      }
    }
  }
  return { header, lines: values() };
}

module.exports = { tableRows };
