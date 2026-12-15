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

const VERSION = '1.0';
const GRAPH_TYPES = Object.freeze({ xy: 1, tags: 2, slices: 3, filmstrip: 4, spectrogram: 5, vector3d: 6, sampleVectors: 7 });
const GRAPH_NAMES = ['XyGraph', 'Tags', 'Slices', 'Filmstrip', 'Spectrogram', 'Vector3D', 'SampleVectors'];
const MAX_ID = 0xffffffff;

function registeredCatalogue(catalogue) {
  const formats = new Map((catalogue.graphTypes || []).map((entry) => [entry.handle, entry]));
  for (const signal of catalogue.signals) {
    for (const handle of signal.graphTypes || [signal.graphType]) {
      if (!formats.has(handle) && GRAPH_NAMES[handle - 1]) {
        formats.set(handle, { handle, name: GRAPH_NAMES[handle - 1], version: VERSION });
      }
      invariant(
        formats.has(handle),
        'Missing graph format registration for handle ' + handle,
        'unsupportedFormat',
      );
    }
  }
  if (catalogue.signals.some((s) => s.analysis)) {
    for (const handle of [5, 6, 7]) {
      const name = GRAPH_NAMES[handle - 1];
      invariant(!formats.has(handle) || formats.get(handle).name === name, 'Reserved analysis graph handle');
      formats.set(handle, { handle, name, version: VERSION });
    }
  }
  return { ...catalogue, origin: catalogue.origin ?? 0, graphTypes: [...formats.values()] };
}

function catalogueForSelection(raw, signalIds, groupIds) {
  const catalogue = registeredCatalogue(raw);
  if (!signalIds && !groupIds) return catalogue;
  const allowed = new Set(signalIds);
  const selectedGroups = new Set(groupIds);
  function collect(nodes, selected = false) {
    for (const node of nodes) {
      if (Array.isArray(node.children)) {
        const include = selected || groupIds?.has(node.id);
        if (include) selectedGroups.add(node.id);
        collect(node.children, include);
      } else if (selected) allowed.add(node.signalId ?? node.id);
    }
  }
  if (groupIds) collect(catalogue.tree || []);
  const initial = catalogue.signals.filter(signal => allowed.has(signal.id));
  const assignedStreams = new Set([...initial.map(signal => signal.streamId), ...selectedGroups]);
  const assignedScopes = new Set(initial.flatMap(signal => signal.rangeScopeIds || []));
  for (const scope of catalogue.rangeScopes || []) {
    if (!assignedScopes.has(scope.id) && !assignedStreams.has(scope.streamId)) continue;
    for (const id of scope.infoLane?.signalIds || []) {
      const annotation = catalogue.signals.find(signal => signal.id === id);
      if (annotation?.infoOnly && annotation.streamId === scope.streamId) allowed.add(id);
    }
  }
  const signals = catalogue.signals.filter((signal) => allowed.has(signal.id));
  const streamIds = new Set([...signals.map((signal) => signal.streamId), ...selectedGroups]);
  function prune(nodes) {
    const entries = [];
    for (const node of nodes) {
      if (Array.isArray(node.children)) {
        const children = prune(node.children);
        if (children.length || streamIds.has(node.id)) entries.push({ ...node, children });
      } else if (allowed.has(node.signalId ?? node.id)) {
        entries.push(node);
      }
    }
    return entries;
  }
  const scopes = new Set(signals.flatMap((s) => s.rangeScopeIds || []));
  return {
    ...catalogue,
    signals,
    tree: prune(catalogue.tree || []),
    // A selected stream can contain inspectable arrays but no scalar graph signals.
    rangeScopes: (catalogue.rangeScopes || []).filter((scope) => scopes.has(scope.id ?? scope) || streamIds.has(scope.streamId)),
    ...(Array.isArray(catalogue.streams)
      ? {
          streams: catalogue.streams.filter((stream) => streamIds.has(stream.id)),
        }
      : {}),
  };
}

function isId(value) {
  return Number.isInteger(value) && value > 0 && value <= MAX_ID;
}

function invariant(condition, message, code = 'invalidRequest') {
  if (!condition) throw Object.assign(new Error(message), { code });
}

function validateViewport(req, sessionId, sourceId) {
  invariant(
    req.version === VERSION && req.sessionId === sessionId && req.sourceId === sourceId,
    'The viewport request does not match its binding.',
  );
  invariant(isId(req.requestId) && isId(req.viewportRevision), 'Invalid request or viewport revision.');
  invariant(
    Number.isFinite(req.start) && Number.isFinite(req.end) && req.start < req.end,
    'The visible interval must be finite and nonempty.',
  );
  invariant(
    Number.isFinite(req.t0) &&
      Number.isFinite(req.dt) &&
      req.dt > 0 &&
      Number.isInteger(req.width) &&
      req.width >= 1 &&
      req.width <= 32766,
    'Invalid viewport raster.',
  );
  // Allow normal floating-point rounding when endpoints fall on pixel boundaries.
  const rasterEnd = req.t0 + req.width * req.dt;
  const tolerance = Number.EPSILON * Math.max(Math.abs(req.t0), Math.abs(rasterEnd), req.dt) * 4;
  invariant(
    Number.isFinite(rasterEnd) &&
      req.start >= req.t0 - tolerance &&
      req.end <= rasterEnd + tolerance &&
      req.start < req.t0 + req.dt + tolerance &&
      req.end > rasterEnd - req.dt - tolerance,
    'The raster must cover the visible interval.',
  );
  invariant(
    Array.isArray(req.traces) && Array.isArray(req.rangeScopeIds),
    'Expected traces and rangeScopeIds.',
  );
  invariant(req.traces.length + req.rangeScopeIds.length <= 512,
    'A viewport request may contain at most 512 graph and range targets.');
  invariant(req.includeTimeSlots === undefined || typeof req.includeTimeSlots === 'boolean',
    'includeTimeSlots must be a boolean.');
  const traceIds = new Set();
  for (const trace of req.traces) {
    invariant(
      trace && isId(trace.traceId) && !traceIds.has(trace.traceId),
      'Trace IDs must be unique positive integers.',
    );
    traceIds.add(trace.traceId);
  }
  invariant(
    req.rangeScopeIds.every(isId) && new Set(req.rangeScopeIds).size === req.rangeScopeIds.length,
    'Range scope IDs must be unique positive integers.',
  );
}

function validateTrace(trace, signal, signals) {
  invariant(
    typeof trace.signalId === 'string' && trace.signalId && signal,
    'Unknown signal.',
    'unknownTarget',
  );
  if (trace.analysis) {
    const { inputs, spacing } = trace.analysis;
    invariant(Number.isInteger(trace.height) && trace.height > 0, 'Invalid analysis lane height');
    invariant([5, 6, 7].includes(trace.graphType) && Array.isArray(inputs) && inputs[0] === signal.id &&
      inputs.length >= 1 && inputs.length <= 8 && new Set(inputs).size === inputs.length &&
      inputs.every((id) => signals?.get(id)?.analysis), 'Invalid analysis inputs');
    invariant(trace.graphType !== 5 || inputs.length === 1, 'Spectrogram requires one input');
    invariant(trace.graphType !== 6 || inputs.length === 3, 'Vector3D requires three inputs');
    invariant(Number.isInteger(spacing) && spacing >= 8 && spacing <= 512, 'Invalid analysis raster spacing');
    invariant(trace.analysis.at === undefined || Number.isFinite(trace.analysis.at), 'Invalid analysis cursor');
    return;
  }
  const formats = signal.graphTypes || [signal.graphType];
  invariant(
    formats.includes(trace.graphType),
    'Unsupported graph type for the requested signal.',
    'unsupportedFormat',
  );
  invariant(Number.isInteger(trace.height) && trace.height > 0, 'Trace height must be a positive integer.');
  if (trace.graphType === GRAPH_TYPES.xy) {
    const scale = trace.scale;
    invariant(
      scale &&
        (scale.mode === 'auto' ||
          (scale.mode === 'fixed' &&
            Number.isFinite(scale.min) &&
            Number.isFinite(scale.max) &&
            scale.min < scale.max)),
      'Invalid XY scale.',
    );
  }
}

function binaryHeader(bytes, headerBytes, req, targetId, revision, graphType, kind) {
  const block = new Uint8Array(headerBytes + bytes);
  const view = new DataView(block.buffer);
  view.setUint32(0, block.length, true);
  view.setUint16(4, headerBytes, true);
  view.setUint8(6, 1);
  view.setUint16(8, graphType, true);
  view.setUint8(10, kind);
  view.setUint32(12, req.sessionId, true);
  view.setUint32(16, req.requestId, true);
  view.setUint32(20, targetId, true);
  view.setUint32(24, req.viewportRevision, true);
  view.setUint32(28, revision, true);
  view.setFloat64(32, req.t0, true);
  view.setFloat64(40, req.dt, true);
  return block;
}

function scaleLimits(trace, values) {
  if (trace.scale.mode === 'fixed') return [trace.scale.min, trace.scale.max];
  if (values.points.length === 0) return [0, 0];
  let lo = values.yMin;
  let hi = values.yMax;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = Infinity;
    hi = -Infinity;
    for (const p of values.points) {
      lo = Math.min(lo, p.min, p.next);
      hi = Math.max(hi, p.max, p.next);
    }
  }
  if (lo === hi) {
    const margin = Math.max(1e-12, Math.abs(lo) * 0.01);
    lo = Math.max(-Number.MAX_VALUE, lo - margin);
    hi = Math.min(Number.MAX_VALUE, hi + margin);
  }
  invariant(
    Number.isFinite(lo) && Number.isFinite(hi) && lo < hi,
    'The data source returned an invalid XY scale.',
    'readFailed',
  );
  return [lo, hi];
}

function yCode(value, lo, hi) {
  if (value <= lo) return 0;
  if (value >= hi) return 4095;
  const span = hi - lo;
  const fraction = Number.isFinite(span) ? (value - lo) / span : (value / 2 - lo / 2) / (hi / 2 - lo / 2);
  return Math.round(fraction * 4095);
}

function annotations(words, point, lo, hi) {
  if (point.overflow) words.push(0xc010);
  if (point.cycles !== undefined && point.cycles !== null) {
    invariant(
      typeof point.cycles !== 'number' || Number.isSafeInteger(point.cycles),
      'Cycles must retain signed 64-bit precision.',
      'readFailed',
    );
    const count = BigInt(point.cycles);
    invariant(BigInt.asIntN(64, count) === count, 'Cycles exceed the signed 64-bit range.', 'readFailed');
    let bits = BigInt.asUintN(64, count);
    words.push(0xc026);
    for (let i = 0; i < 6; ++i) {
      words.push(0xd000 | Number(bits & 0xfffn));
      bits >>= 12n;
    }
  }
  let clipped = 0;
  for (const [index, value] of [point.min, point.max, point.next].entries()) {
    if (value < lo) clipped |= 1 << (index * 2);
    if (value > hi) clipped |= 2 << (index * 2);
  }
  if (clipped) words.push(0xc031, 0xd000 | clipped);
}

function encodeXY(req, trace, revision, values) {
  invariant(
    values && Array.isArray(values.points),
    'The data source returned invalid XY points.',
    'readFailed',
  );
  const [lo, hi] = scaleLimits(trace, values);
  const words = [];
  let implicit = null;
  let previous = -2;
  for (const point of values.points) {
    invariant(
      Number.isInteger(point.x) &&
        point.x > previous &&
        point.x < req.width &&
        Number.isFinite(point.min) &&
        Number.isFinite(point.max) &&
        Number.isFinite(point.next) &&
        point.min <= point.max &&
        (point.x !== -1 || (point.min === point.max && point.min === point.next)),
      'Invalid point in the data source XY raster.',
      'readFailed',
    );
    if (point.x !== implicit) words.push(point.x + 1);
    previous = point.x;
    const min = yCode(point.min, lo, hi);
    const max = yCode(point.max, lo, hi);
    const next = yCode(point.next, lo, hi);
    if (min === max && min === next) {
      words.push(0x8000 | min);
      implicit = point.x + 1;
    } else {
      words.push(0x9000 | min, 0xa000 | max, 0xb000 | next);
      implicit = null;
    }
    annotations(words, point, lo, hi);
  }
  if (values.continuesRight && words.length) words.push(0xc040);
  const result = binaryHeader(words.length * 2, 64, req, trace.traceId, revision, trace.graphType, 1);
  const view = new DataView(result.buffer);
  view.setFloat64(48, lo, true);
  view.setFloat64(56, hi, true);
  for (let i = 0; i < words.length; ++i) view.setUint16(64 + i * 2, words[i], true);
  return result;
}

function encodeRanges(req, scopeId, revision, ranges) {
  invariant(Array.isArray(ranges), 'Expected a range record array.', 'readFailed');
  const result = binaryHeader(ranges.length * 5, 48, req, scopeId, revision, 0, 2);
  const view = new DataView(result.buffer);
  ranges.forEach(({ x1, x2, what }, i) => {
    invariant(
      Number.isInteger(x1) &&
        Number.isInteger(x2) &&
        x1 >= -1 &&
        x1 <= x2 &&
        x2 <= req.width &&
        Number.isInteger(what) &&
        what >= 0 &&
        what <= 255,
      'Invalid range marker.',
      'readFailed',
    );
    view.setUint16(48 + i * 5, x1 + 1, true);
    view.setUint16(50 + i * 5, x2 + 1, true);
    view.setUint8(52 + i * 5, what);
  });
  return result;
}

class GraphEncoderRegistry {
  constructor() {
    this.encoders = new Map([[GRAPH_TYPES.xy, encodeXY]]);
    this.register(GRAPH_TYPES.spectrogram, (req, trace, revision, data) => {
      const block = binaryHeader(data.pixels.length, 60, req, trace.traceId, revision, trace.graphType, 1);
      const view = new DataView(block.buffer);
      view.setFloat64(48, data.rate, true);
      view.setUint16(56, data.columns, true);
      view.setUint16(58, data.bins, true);
      block.set(data.pixels, 60);
      return block;
    });
    for (const type of [GRAPH_TYPES.tags, GRAPH_TYPES.slices, GRAPH_TYPES.filmstrip, GRAPH_TYPES.vector3d, GRAPH_TYPES.sampleVectors]) {
      this.register(type, (req, trace, revision, values) => {
        invariant(Array.isArray(values?.items), 'Expected graph items.', 'readFailed');
        const body = values.items.length
          ? new TextEncoder().encode(JSON.stringify(values.items))
          : new Uint8Array(0);
        const block = binaryHeader(body.length, 48, req, trace.traceId, revision, trace.graphType, 1);
        block.set(body, 48);
        return block;
      });
    }
  }

  register(handle, encode) {
    invariant(
      Number.isInteger(handle) && handle > 0 && handle <= 65535 && typeof encode === 'function',
      'Invalid graph encoder registration.',
    );
    this.encoders.set(handle, encode);
  }

  encode(req, trace, revision, values) {
    const encoder = this.encoders.get(trace.graphType);
    invariant(encoder, 'No encoder registered for this graph type.', 'unsupportedFormat');
    return encoder(req, trace, revision, values);
  }
}

module.exports = {
  VERSION,
  GRAPH_TYPES,
  GRAPH_NAMES,
  MAX_ID,
  isId,
  invariant,
  registeredCatalogue,
  catalogueForSelection,
  validateViewport,
  validateTrace,
  binaryHeader,
  encodeXY,
  encodeRanges,
  GraphEncoderRegistry,
};
