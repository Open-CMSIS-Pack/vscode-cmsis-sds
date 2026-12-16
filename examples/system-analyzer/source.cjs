'use strict';
// generated with AI
// A protocol adapter owned by an ordinary Node application. No SDS or VS Code APIs.
exports.openSource = () => {
  const ids = ['temperature', 'pressure'];
  const labels = ['Temperature', 'Pressure'];
  const values = [Array.from({ length: 101 }, (_, i) => 20 + 3 * Math.sin(i / 10)),
    Array.from({ length: 101 }, (_, i) => 1000 + 20 * Math.cos(i / 10))];
  const range = { start: 0, end: 10 };
  function signal(id) {
    const index = ids.indexOf(id);
    if (index < 0) throw Object.assign(new Error('Unknown example signal.'), { code: 'unknownTarget' });
    return index;
  }
  return {
    catalogue() {
      const signals = ids.map((id, i) => ({ id, label: labels[i], streamId: id, graphType: 1, rangeScopeIds: [i + 1] }));
      return { sourceId: 'embedding-example', title: 'Independent application', unit: 's', origin: 0, range,
        capabilities: ['navigate'], signals,
        streams: ids.map((id, i) => ({ id, label: labels[i], kind: 'values', ...range, fields: [{ name: id, signalId: id }] })),
        tree: signals.map(item => ({ ...item, kind: 'signal' })),
        rangeScopes: ids.map((id, i) => ({ id: i + 1, scope: 'stream', streamId: id })) };
    },
    fit() { return range; },
    cursor({ signalId, time }) {
      const index = signal(signalId);
      const sample = Math.min(100, Math.floor(time * 10));
      return sample < 0 ? null : { signalId, time: sample / 10, value: values[index][sample] };
    },
    navigate({ time, mode }) {
      const sample = mode === 'next' ? Math.floor(time * 10) + 1 : Math.ceil(time * 10) - 1;
      return sample < 0 || sample > 100 ? null : { time: sample / 10 };
    },
    inspect({ streamId, time }) {
      const value = this.cursor({ signalId: streamId, time });
      return value && { streamId, time: value.time, header: {}, records: [{ [streamId]: value.value }] };
    },
    viewport({ signalId }, { t0, dt, width }, { signal: abort }) {
      const data = values[signal(signalId)];
      const points = [];
      for (let i = 0; i < data.length; i++) {
        abort.throwIfAborted();
        const x = Math.floor((i / 10 - t0) / dt);
        if (x < -1 || x >= width) continue;
        const value = data[i];
        const last = points[points.length - 1];
        if (last?.x === x) {
          last.min = Math.min(last.min, value);
          last.max = Math.max(last.max, value);
          last.next = value;
        } else points.push({ x, min: value, max: value, next: value });
      }
      return { points, continuesRight: t0 + dt * width < range.end };
    },
    ranges() { return []; },
    dispose() {},
  };
};
