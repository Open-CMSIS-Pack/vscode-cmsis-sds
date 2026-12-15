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

// Local modifications generated with AI.

'use strict';

const {
  VERSION,
  isId,
  invariant,
  catalogueForSelection,
  validateViewport,
  validateTrace,
  GraphEncoderRegistry,
  encodeRanges,
} = require('../../backends/viewer-backend/protocol');
const { analysisViewport } = require('../../backends/viewer-backend/analysis');
const { PlaybackClock } = require('../../backends/viewer-backend/playback');
const { UI_EVENT_VERSION, EVENT_FLOW_VERSION, SessionEvents } = require('cmsis-timeline-ui/ui-events');

const { RecordingSnapshot: ReportSource } = require('../../backends/viewer-backend/recording');

function attach(scope, { onViewerInput } = {}) {
  let source,
    clock,
    uiEventVersion,
    events,
    registered = false;
  const sessionId = 1;
  const registry = new GraphEncoderRegistry();
  const active = new Map();
  let activeCalls = 0, activeTargets = 0;
  const allowedStream = id => source.catalogue.streams.some(stream => stream.id === id);
  function validateSelection(params) {
    invariant(params && typeof params === 'object' && !Array.isArray(params), 'Invalid parameters');
    if (params.streamId !== undefined) invariant(allowedStream(params.streamId), 'Unknown stream.', 'unknownTarget');
    if (params.signalId !== undefined) invariant(source.signals.has(params.signalId), 'Unknown signal.', 'unknownTarget');
    if (params.streamIds !== undefined) invariant(Array.isArray(params.streamIds) && params.streamIds.every(allowedStream), 'Unknown streams.', 'unknownTarget');
  }
  const send = (message) => scope.postMessage(message);
  scope.onmessage = async ({ data: m }) => {
    try {
      if (m.type === 'init') {
        invariant(!source, 'The report source is already initialized.');
        source = new ReportSource(m.capture);
        source.catalogue = catalogueForSelection(source.catalogue, m.signalIds);
        source.signals = new Map(source.catalogue.signals.map(signal => [signal.id, signal]));
        clock = new PlaybackClock(source.catalogue.unit, (state) =>
          events.send({ type: 'playback', sessionId, ...state }),
        );
        return;
      }
      if (!source) throw new Error('The embedded recording has not loaded.');
      if (m.type === 'register' && m.version === VERSION) {
        if (registered) return;
        registered = true;
        uiEventVersion = m.uiEventVersion === UI_EVENT_VERSION ? UI_EVENT_VERSION : undefined;
        events = new SessionEvents({
          sessionId, direction: 'toWorker', flow: uiEventVersion && m.eventFlow, write: send,
          handle: event => {
            if (uiEventVersion && ['wheel', 'pointer'].includes(event.name))
              return onViewerInput?.(event.name, event.params, { sessionId });
          },
          onError: error => send({ type: 'error', sessionId, message: error.message }),
        });
        send({
          type: 'registered',
          version: VERSION,
          uiEventVersion,
          eventFlow: events.flow ? EVENT_FLOW_VERSION : undefined,
          sessionId,
          sourceId: source.catalogue.sourceId,
          catalogue: source.catalogue,
          catalogueRevision: 1,
          dataRevision: 1,
        });
        return;
      }
      if (!registered || m.sessionId !== sessionId) return;
      if (events.receive(m)) return;
      if (m.type === 'call') {
        const params = m.params || {};
        invariant(isId(m.requestId), 'Invalid call.');
        invariant(activeCalls < 8, 'Report call capacity exceeded.');
        validateSelection(params);
        activeCalls++;
        try {
          let result;
          if (m.method === 'play' && params.streamId !== undefined) {
            const stream = source.catalogue.streams.find(stream => stream.id === params.streamId);
            invariant(!stream.error && stream.status !== 'error', 'Stream is unavailable.', 'readFailed');
          }
          if (['play', 'seek', 'pause'].includes(m.method)) result = clock[m.method](params);
          else {
            invariant(source.catalogue.capabilities.includes(m.method), 'Operation unavailable in this report.', 'unsupportedFormat');
            result = await source[m.method](params);
          }
          send({ type: 'result', requestId: m.requestId, sessionId, result });
        } finally { activeCalls--; }
      } else if (m.type === 'viewportCancel') {
        const op = active.get(m.requestId);
        if (op?.revision === m.viewportRevision) op.abort.abort();
      } else if (m.type === 'viewport') {
        invariant(Array.isArray(m.traces) && Array.isArray(m.rangeScopeIds), 'Expected viewport targets.');
        const targets = m.traces.length + m.rangeScopeIds.length;
        invariant(targets <= 512, 'Report viewport target limit exceeded.');
        validateViewport(m, sessionId, source.catalogue.sourceId);
        invariant(m.rangeScopeIds.every(id => source.catalogue.rangeScopes.some(scope => scope.id === id)), 'Unknown range scope.', 'unknownTarget');
        const prior = active.get(m.requestId);
        if (prior) {
          prior.abort.abort();
          throw new Error('Duplicate active viewport request ID.');
        }
        invariant(active.size < 8 && activeTargets + targets <= 1024, 'Report viewport capacity exceeded.');
        activeTargets += targets;
        const op = { abort: new AbortController(), revision: m.viewportRevision };
        active.set(m.requestId, op);
        const handle = async (kind, id, trace) => {
          try {
            let block;
            if (kind === 'ranges') block = encodeRanges(m, id, 1, source.ranges(id, m));
            else {
              validateTrace(trace, source.signals.get(trace.signalId), source.signals);
              const data = trace.analysis
                ? await analysisViewport(source, trace, m, source.signals, source.catalogue.unit, {signal: op.abort.signal})
                : await source.viewport(trace, m, op.abort.signal);
              block = registry.encode(m, trace, 1, data);
            }
            if (!op.abort.signal.aborted) scope.postMessage(block.buffer, [block.buffer]);
          } catch (error) {
            if (!op.abort.signal.aborted)
              send({
                type: 'viewportError',
                version: VERSION,
                sessionId,
                requestId: m.requestId,
                viewportRevision: m.viewportRevision,
                kind,
                targetId: id,
                code: error.code || 'readFailed',
                message: error.message,
              });
          }
        };
        try {
          await Promise.all([
            ...m.traces.map((t) => handle('graph', t.traceId, t)),
            ...m.rangeScopeIds.map((id) => handle('ranges', id)),
          ]);
        } finally {
          activeTargets -= targets;
          if (active.get(m.requestId) === op) active.delete(m.requestId);
        }
      }
    } catch (error) {
      if (m.type === 'viewport')
        send({
          type: 'viewportError',
          version: VERSION,
          sessionId,
          requestId: m.requestId,
          viewportRevision: m.viewportRevision,
          kind: 'request',
          targetId: 0,
          code: error.code || 'invalidRequest',
          message: error.message,
        });
      else if (m.type === 'call')
        send({ type: 'error', sessionId, requestId: m.requestId, code: error.code || 'readFailed', message: error.message });
      else send({ type: 'error', sessionId, message: error.message });
    }
  };
}

if (typeof globalThis.self !== 'undefined' && typeof globalThis.document === 'undefined') attach(globalThis.self);
module.exports = { ReportSource, attach };
