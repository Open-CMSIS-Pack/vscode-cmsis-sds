'use strict';

// The immutable viewer requests cursor values and inspection for every displayed
// lane together. Bound execution separately from admission so ordinary fan-out
// does not discard values while file reads are still outstanding.
class ViewerCalls {
  constructor(runtime) {
    this.runtime = runtime;
    this.pending = [];
    this.bytes = 0;
  }

  run(session, context, method, params, operation) {
    context.signal.throwIfAborted();
    const bytes = Buffer.byteLength(JSON.stringify({ method, params }));
    const queued = session.pendingCalls ?? 0;
    const queuedBytes = session.pendingCallBytes ?? 0;
    if (queued >= 256 || this.pending.length >= 1024 || queuedBytes + bytes > 2 * 1024 * 1024 ||
        this.bytes + bytes > 8 * 1024 * 1024) {
      return Promise.reject(Object.assign(new Error('Viewer call queue limit exceeded; retry after outstanding work completes.'),
        { code: 'readFailed' }));
    }
    return new Promise((resolve, reject) => {
      const entry = { session, context, bytes, operation, resolve, reject };
      entry.abort = () => {
        const index = this.pending.indexOf(entry);
        if (index < 0) return;
        this.remove(index);
        reject(context.signal.reason);
        this.drain();
      };
      context.signal.addEventListener('abort', entry.abort, { once: true });
      session.pendingCalls = queued + 1;
      session.pendingCallBytes = queuedBytes + bytes;
      this.bytes += bytes;
      this.pending.push(entry);
      this.drain();
    });
  }

  remove(index) {
    const [entry] = this.pending.splice(index, 1);
    entry.context.signal.removeEventListener('abort', entry.abort);
    entry.session.pendingCalls--;
    entry.session.pendingCallBytes -= entry.bytes;
    this.bytes -= entry.bytes;
    return entry;
  }

  drain() {
    while (this.runtime.activeCalls < 32) {
      const index = this.pending.findIndex(entry => entry.session.activeCalls < 8);
      if (index < 0) return;
      const entry = this.remove(index);
      entry.session.activeCalls++;
      this.runtime.activeCalls++;
      Promise.resolve().then(() => {
        entry.context.signal.throwIfAborted();
        return entry.operation();
      }).then(entry.resolve, entry.reject).finally(() => {
        entry.session.activeCalls--;
        this.runtime.activeCalls--;
        this.drain();
      });
    }
  }
}

module.exports = { ViewerCalls };
