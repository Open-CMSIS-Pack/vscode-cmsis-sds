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

const { SessionEvents: PackageSessionEvents } = require('cmsis-timeline-ui/ui-events');

/** Transport resource guard around the immutable package's event endpoint. */
class SessionEvents extends PackageSessionEvents {
  withinBudget(pending) {
    if (!pending.size) return true;
    // Read the pinned endpoint's retained messages; never replace its queues or
    // alter delivery, acknowledgement, ordering, or coalescing behavior.
    let bytes = 0;
    if (pending.size <= 256) {
      for (const entry of pending.values()) {
        bytes += Buffer.byteLength(JSON.stringify(entry.message));
        if (bytes > 2 * 1024 * 1024) break;
      }
      if (bytes <= 2 * 1024 * 1024) return true;
    }
    this.close();
    this.onError(new Error('Session event queue limit exceeded'));
    return false;
  }

  send(message) {
    const sent = super.send(message);
    return this.withinBudget(this.outgoing) && sent;
  }

  receive(message) {
    const received = super.receive(message);
    if (received) this.withinBudget(this.incoming);
    return received;
  }
}

module.exports = { SessionEvents };
