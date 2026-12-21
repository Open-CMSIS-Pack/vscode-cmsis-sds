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

const { setImmediate: yieldTurn, setTimeout: delay } = require('node:timers/promises');
const { WebSocket } = require('ws');
const {
  VERSION,
  isId,
  invariant,
  catalogueForSelection,
  validateViewport,
  validateTrace,
  encodeRanges,
} = require('./protocol');
const { analysisViewport } = require('./analysis');
const { PlaybackClock } = require('./playback');
const { UI_EVENT_VERSION, EVENT_FLOW_VERSION, uiEvent, validEvent } = require('cmsis-timeline-ui/ui-events');

const { SessionEvents } = require('./boundedEvents');
const { ViewerCalls } = require('./callScheduler');

const MAX_OUTBOUND_MESSAGE_BYTES = 16 * 1024 * 1024;
const MAX_OUTBOUND_QUEUE_BYTES = 32 * 1024 * 1024;

const callMethods = new Set([
  'fit',
  'cursor',
  'transition',
  'timeSlot',
  'inspect',
  'navigate',
  'media',
  'saveSelection',
  'addTagFile',
  'exportCapture',
  'statistics',
  'exportCsv',
  'setFilter',
  'calibrate',
  'freeze',
  'resume',
]);

function serialise(value) {
  return JSON.stringify(value, (_, item) => (typeof item === 'bigint' ? item.toString() : item));
}

async function callSource(source, method, params, ctx) {
  const permitted = callMethods.has(method) || source.publicMethods?.includes(method);
  invariant(
    permitted &&
      !Object.prototype.hasOwnProperty.call(Object.prototype, method) &&
      typeof source[method] === 'function',
    'Operation is unavailable: ' + method,
    'unsupportedFormat',
  );
  return await source[method](params, ctx);
}

class ViewerSession {
  constructor(runtime, view, ws, id, uiEventVersion, eventFlow) {
    this.runtime = runtime;
    this.view = view;
    this.ws = ws;
    this.id = id;
    this.uiEventVersion = uiEventVersion === UI_EVENT_VERSION ? UI_EVENT_VERSION : undefined;
    this.events = new SessionEvents({
      sessionId: id, direction: 'toWorker', flow: this.uiEventVersion && eventFlow,
      write: message => this.send(message),
      handle: message => this.uiEventVersion && runtime.receiveViewEvent(this, message.name, message.params),
      onError: error => {
        this.send({ type: 'error', sessionId: id, message: error.message });
        if (this.events.closed) this.ws.close(1013, 'Session event queue limit exceeded');
      },
    });
    this.catalogue = null;
    this.signals = new Map();
    this.inFlight = new Map();
    this.activeCalls = 0;
    this.closing = new AbortController();
    this.assignment = new AbortController();
    this.assignmentPending = false;
    this.catalogueRevision = 0;
    this.clock = null;
  }

  context(signal = this.closing.signal) {
    return { sessionId: this.id, signal, notify: (event, payload) => this.runtime.notify(event, payload) };
  }

  send(data) {
    if (this.ws.readyState !== WebSocket.OPEN || this.closing.signal.aborted) return false;
    const payload = data instanceof Uint8Array ? data : serialise(data);
    const bytes = typeof payload === 'string' ? Buffer.byteLength(payload) : payload.byteLength;
    if (bytes > MAX_OUTBOUND_MESSAGE_BYTES) {
      this.ws.close(1009, 'Viewer message exceeds the response size limit');
      return false;
    }
    // A server WebSocket frame adds at most ten header bytes.
    if (this.ws.bufferedAmount + bytes + 10 > MAX_OUTBOUND_QUEUE_BYTES) {
      this.ws.close(1013, 'Viewer cannot keep up with outgoing messages');
      return false;
    }
    this.ws.send(payload, (error) => {
      if (error) this.ws.terminate();
    });
    return true;
  }

  async register() {
    await this.runtime.source.openSession?.(this.context());
    await this.refresh();
  }

  catalogueChanged() {
    if (this.refreshing) this.refreshAgain = true;
    else if (this.registered) this.refresh().catch(error =>
      this.send({ type: 'error', sessionId: this.id, message: error.message }));
  }

  refresh() {
    this.refreshAgain = true;
    this.refreshing ??= Promise.resolve().then(async () => {
      try {
        while (this.refreshAgain && !this.closing.signal.aborted) {
          this.refreshAgain = false;
          try {
            await this.readCatalogue();
          } catch (error) {
            if (!this.refreshAgain) throw error;
          }
        }
      } finally {
        this.refreshing = null;
      }
    });
    return this.refreshing;
  }

  reassign() {
    this.assignment.abort();
    this.assignment = new AbortController();
    this.assignmentPending = true;
    this.clock?.reset();
    for (const operation of this.inFlight.values()) operation.abort.abort();
    return this.refresh();
  }

  async readCatalogue() {
    const assignment = this.assignment;
    const catalogue = await this.runtime.source.catalogue(this.assignmentContext(assignment));
    if (this.closing.signal.aborted || assignment.signal.aborted) return;
    this.catalogue = this.runtime.catalogueFor(this.view, catalogue);
    this.signals = new Map(this.catalogue.signals.map((signal) => [signal.id, signal]));
    this.assignmentPending = false;
    this.catalogueRevision++;
    if (!this.clock) {
      this.clock = new PlaybackClock(catalogue.unit, (payload) =>
        this.events.send({ type: 'playback', sessionId: this.id, ...payload }),
      );
    }
    const registration = !this.registered;
    const message = {
      type: registration ? 'registered' : 'catalogue',
      version: VERSION,
      uiEventVersion: this.uiEventVersion,
      eventFlow: this.events.flow ? EVENT_FLOW_VERSION : undefined,
      sessionId: this.id,
      sourceId: this.runtime.sourceId,
      catalogue: this.catalogue,
      dataRevision: this.runtime.revision,
      catalogueRevision: this.catalogueRevision,
    };
    if (registration) this.send(message);
    else this.events.send(message);
    this.registered = true;
  }

  assignmentContext(assignment) {
    return this.context(AbortSignal.any([assignment.signal, this.closing.signal]));
  }

  async receive(message) {
    if (!this.registered || message.sessionId !== this.id || this.closing.signal.aborted ||
        this.ws.readyState !== WebSocket.OPEN) return;
    if (this.events.receive(message)) return;
    if (this.view.media && message.type !== 'call') return;
    if (message.type === 'viewport') return this.viewport(message);
    if (message.type === 'viewportCancel') {
      const operation = this.inFlight.get(message.requestId);
      if (
        operation &&
        message.version === VERSION &&
        operation.viewportRevision === message.viewportRevision
      ) {
        operation.abort.abort();
      }
      return;
    }
    if (message.type === 'call') {
      const { method, requestId } = message;
      const assignment = this.assignment;
      let params = message.params ?? {};
      try {
        invariant(isId(requestId) && params && typeof params === 'object', 'Invalid operation request.');
        invariant(!this.assignmentPending, 'Viewer selection is being refreshed.', 'readFailed');
        if (this.view.media)
          invariant(method === 'media' && params.action === 'image' && params.streamId === this.view.media.streamId &&
            this.catalogue.streams.some(stream => stream.id === params.streamId), 'Unknown media target.', 'unknownTarget');
        let result;
        if (method === 'play' || method === 'pause' || method === 'seek') {
          if (method === 'play' && params.streamId !== undefined) {
            const streams = this.catalogue.streams ?? this.catalogue.signals.map(signal => ({ id: signal.streamId }));
            const stream = streams.find(stream => stream.id === params.streamId);
            invariant(stream, 'Unknown playback stream.', 'unknownTarget');
            invariant(stream.status !== 'error', 'Playback stream data is unavailable.', 'readFailed');
          }
          result = this.clock[method](params);
        } else {
          invariant(
            callMethods.has(method) || this.runtime.source.viewerMethods?.includes(method),
            'Operation is unavailable to this viewer.',
            'unsupportedFormat',
          );
          if (method === 'timeSlot') invariant(this.catalogue.rangeScopes?.some(scope => scope.id === params.scopeId), 'Unknown range scope.', 'unknownTarget');
          if (params.signalId)
            invariant(this.signals.has(params.signalId), 'Unknown signal.', 'unknownTarget');
          if (this.view.signalIds || this.view.groupIds) {
            const streams = new Set(this.catalogue.streams?.map((stream) => stream.id) || []);
            if (params.streamId) invariant(streams.has(params.streamId), 'Unknown stream.', 'unknownTarget');
            if (Array.isArray(params.streamIds))
              invariant(
                params.streamIds.every((id) => streams.has(id)),
                'Unknown stream selection.',
                'unknownTarget',
              );
            if (Array.isArray(params.signalIds))
              invariant(
                params.signalIds.every((id) => this.signals.has(id)),
                'Unknown signal selection.',
                'unknownTarget',
              );
            if (
              !params.streamIds &&
              ['fit', 'navigate', 'statistics', 'exportCsv', 'exportCapture'].includes(method)
            ) {
              params = {
                ...params,
                streamIds: [...streams],
                signalIds: params.signalIds || [...this.signals.keys()],
              };
            }
          }
          const context = this.assignmentContext(assignment);
          if (method === 'cursor' || method === 'inspect') {
            this.runtime.calls ??= new ViewerCalls(this.runtime);
            result = await this.runtime.calls.run(this, context, method, params,
              () => callSource(this.runtime.source, method, params, context));
          } else {
            invariant(this.activeCalls < 8 && this.runtime.activeCalls < 32,
              'Too many active viewer calls; retry after outstanding work completes.', 'readFailed');
            this.activeCalls++;
            this.runtime.activeCalls++;
            try {
              result = await callSource(this.runtime.source, method, params, context);
            } finally {
              this.activeCalls--;
              this.runtime.activeCalls--;
              this.runtime.calls?.drain();
            }
          }
        }
        assignment.signal.throwIfAborted();
        this.send({ type: 'result', sessionId: this.id, requestId, result });
      } catch (error) {
        this.send({
          type: 'error',
          sessionId: this.id,
          requestId,
          code: assignment.signal.aborted ? 'readFailed' : (error.code || 'readFailed'),
          message: assignment.signal.aborted ? 'Viewer selection changed during the request.' : error.message,
        });
      }
    }
  }

  sendViewEvent(name, params) {
    if (!this.registered || !this.uiEventVersion || this.closing.signal.aborted ||
        this.ws.readyState !== WebSocket.OPEN) return false;
    const message = uiEvent(this.id, name, params);
    if (!validEvent(message, this.id, 'toGui')) return false;
    return this.events.send(message);
  }

  viewportError(req, kind, targetId, error) {
    const validCodes = ['unknownTarget', 'invalidRequest', 'unsupportedFormat', 'readFailed'];
    const code = validCodes.includes(error.code) ? error.code : 'readFailed';
    this.send({
      type: 'viewportError',
      version: VERSION,
      sessionId: this.id,
      requestId: req.requestId,
      viewportRevision: req.viewportRevision,
      kind,
      targetId,
      code,
      message: error.message,
    });
  }

  async viewport(req) {
    let operation;
    try {
      validateViewport(req, this.id, this.runtime.sourceId);
      invariant(!this.assignmentPending, 'Viewer selection is being refreshed.', 'readFailed');
      const prior = this.inFlight.get(req.requestId);
      // An ambiguous duplicate cannot take ownership of the first request's remaining results.
      prior?.abort.abort();
      invariant(!prior, 'Duplicate active viewport request ID.');
      invariant(this.inFlight.size < 8 && this.runtime.activeViewports < 32,
        'Too many active viewport requests; retry after outstanding work completes.', 'readFailed');
      const targetCount = req.traces.length + req.rangeScopeIds.length;
      invariant(this.runtime.activeViewportTargets + targetCount <= 1024,
        'Worker viewport target limit (1024) reached; retry after outstanding work completes.', 'readFailed');
      operation = { abort: new AbortController(), viewportRevision: req.viewportRevision, targetCount };
      this.inFlight.set(req.requestId, operation);
      this.runtime.activeViewports++;
      this.runtime.activeViewportTargets += targetCount;
      const revision = this.runtime.revision;
      const context = this.context(operation.abort.signal);
      const source = this.runtime.source;
      // Mutable adapters can pin an immutable reader for the lifetime of one viewport.
      const reader = (await source.snapshot?.(req, context)) || source;
      const immutable = reader !== source;
      const checkSnapshot = () => {
        if (revision !== this.runtime.revision)
          throw new Error('The source data changed during the request.');
      };
      const targets = [
        ...req.traces.map((trace) => ({ kind: 'graph', id: trace.traceId, trace })),
        ...req.rangeScopeIds.map((id) => ({ kind: 'ranges', id })),
      ];
      // Small groups give each session progress between rows while slow reads overlap.
      let next = 0;
      const serveNext = async () => {
        while (next < targets.length && !operation.abort.signal.aborted && this.ws.readyState === WebSocket.OPEN) {
          const { kind, id, trace } = targets[next++];
          await yieldTurn();
          if (operation.abort.signal.aborted) break;
          try {
            while (this.ws.readyState === WebSocket.OPEN && this.ws.bufferedAmount > 1024 * 1024)
              await delay(8, null, { signal: operation.abort.signal });
            if (this.ws.readyState !== WebSocket.OPEN) break;
            checkSnapshot();
            let block;
            if (kind === 'graph') {
              validateTrace(trace, this.signals.get(trace.signalId), this.signals);
              const values = trace.analysis
                ? await analysisViewport(reader, trace, req, this.signals, this.catalogue.unit, context)
                : await reader.viewport(trace, req, context);
              operation.abort.signal.throwIfAborted();
              checkSnapshot();
              if (!this.signals.has(trace.signalId))
                throw Object.assign(new Error('Signal was removed.'), { code: 'unknownTarget' });
              block = this.runtime.registry.encode(req, trace, revision, values);
            } else {
              const known = this.catalogue.rangeScopes || [];
              invariant(
                known.some((scope) => (scope.id ?? scope) === id),
                'Unknown range scope.',
                'unknownTarget',
              );
              const ranges = await reader.ranges(id, req, context);
              operation.abort.signal.throwIfAborted();
              checkSnapshot();
              block = encodeRanges(req, id, revision, ranges);
            }
            if (!operation.abort.signal.aborted) this.send(block);
          } catch (error) {
            if (!operation.abort.signal.aborted) this.viewportError(req, kind, id, error);
          }
        }
      };
      try {
        await Promise.all(Array.from({ length: Math.min(8, targets.length) }, serveNext));
      } finally {
        if (immutable) await reader.release?.();
      }
    } catch (error) {
      if (!operation?.abort.signal.aborted) this.viewportError(req, 'request', 0, error);
    } finally {
      if (operation) {
        this.inFlight.delete(req.requestId);
        this.runtime.activeViewports--;
        this.runtime.activeViewportTargets -= operation.targetCount;
      }
    }
  }

  async dispose() {
    if (this.closing.signal.aborted) return;
    this.closing.abort();
    this.events.close();
    this.hostEvent?.resolve();
    this.clock?.stopTimer();
    for (const operation of this.inFlight.values()) operation.abort.abort();
    if (this.view.session === this) this.view.session = null;
    await this.runtime.source.closeSession?.(this.context());
  }
}

module.exports = { ViewerSession, catalogueForSelection, callSource, serialise };
