'use strict';

const { invariant } = require('./protocol');
const units = { ns: 1e9, us: 1e6, µs: 1e6, ms: 1e3, s: 1 };

class PlaybackClock {
  constructor(unit, notify) {
    this.unitsPerSecond = units[unit] || units.ns;
    this.notify = notify;
    this.timer = null;
    this.anchor = 0;
    this.start = 0;
    this.end = 0;
    this.rate = 1;
    this.streamId = undefined;
  }

  now() {
    if (!this.timer) return this.anchor;
    const elapsed = (performance.now() - this.startedAt) / 1000;
    return Math.min(this.end, this.anchor + elapsed * this.unitsPerSecond * this.rate);
  }

  state(time = this.now()) {
    return { time, playing: Boolean(this.timer), rate: this.rate, streamId: this.streamId };
  }

  publish(time) {
    const state = this.state(time);
    this.notify(state);
    return state;
  }

  play({ time = this.now(), start = time, end, rate = 1, streamId }) {
    invariant(
      [time, start, end, rate].every(Number.isFinite) && start <= end && rate > 0,
      'Invalid playback interval.',
    );
    this.stopTimer();
    this.start = start;
    this.end = end;
    this.anchor = Math.max(start, Math.min(end, time));
    this.startedAt = performance.now();
    this.rate = rate;
    this.streamId = streamId;
    if (this.anchor < this.end) {
      this.timer = setInterval(() => {
        const time = this.now();
        if (time === this.end) {
          this.anchor = this.end;
          this.stopTimer();
        }
        this.publish(time);
      }, 30);
      this.timer.unref?.();
    }
    return this.publish(this.anchor);
  }

  seek({ time, playing }) {
    invariant(
      Number.isFinite(time) && (playing === undefined || typeof playing === 'boolean'),
      'Invalid playback position.',
    );
    // An explicit playback intent survives the old clock reaching its end in transit.
    // A cursor outside this stream can still inspect another stream at that exact time.
    const resume = playing === undefined
      ? Boolean(this.timer)
      : playing && time >= this.start && time < this.end;
    if (resume) {
      return this.play({ time, start: this.start, end: this.end, rate: this.rate, streamId: this.streamId });
    }
    this.stopTimer();
    this.anchor = time;
    return this.publish(time);
  }

  pause() {
    this.anchor = this.now();
    this.stopTimer();
    return this.publish(this.anchor);
  }

  reset() {
    if (this.start === this.end && this.streamId === undefined && !this.timer) return;
    this.anchor = this.now();
    this.stopTimer();
    this.start = this.end = this.anchor;
    this.streamId = undefined;
    this.rate = 1;
    this.publish(this.anchor);
  }

  stopTimer() {
    clearInterval(this.timer);
    this.timer = null;
  }
}

module.exports = { PlaybackClock };
