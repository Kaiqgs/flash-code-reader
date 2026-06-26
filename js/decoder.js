// Decodes ON/OFF edge events into flash codes (Mitsubishi pulse-width scheme).
//
// It consumes abstract edges — { state, t } — so the source can be the camera
// detector OR a manual tap button; the decoder doesn't care. Pure timing logic,
// no DOM, no knowledge of where the edges come from.
//
// Algorithm per code:
//   - an ON segment >= onLongThresholdMs is a "long"  -> tens++
//   - an ON segment <  onLongThresholdMs is a "short" -> units++
//   - an OFF gap >= interCodeGapMs ends the code -> emit tens*10 + units
//   - a code is only emitted if it had at least one long flash (real codes are
//     two digits, 11..54). Uniform short blinks with no long = "no codes"
//     heartbeat, reported via onStatus('normal').
//
// tick(now) is the watchdog: it fires the end-of-code when the light simply
// stays off long enough (the next ON edge may never come, since the signal loops
// with a long gap between repeats).

export class FlashDecoder {
  constructor(timing = {}, { onCode = () => {}, onStatus = () => {}, onEvent = () => {} } = {}) {
    this.timing = Object.assign(
      { onLongThresholdMs: 800, interCodeGapMs: 2200, minPulseMs: 80, heartbeatMs: 6000 },
      timing,
    );
    this.onCode = onCode;
    this.onStatus = onStatus;
    this.onEvent = onEvent; // raw timing feed: { kind:'on'|'off'|'code', ... }
    this.reset();
  }

  reset() {
    this.lastState = null;
    this.lastEdgeT = 0;
    this.emittedThisGap = false;
    this._status = null;
    this._newCode(0);
  }

  _newCode(t) {
    this.cur = { tens: 0, units: 0, pulses: 0, anyLong: false, started: false, startT: t, durations: [] };
  }

  pushEdge({ state, t }) {
    if (this.lastState === null) {
      this.lastState = state;
      this.lastEdgeT = t;
      if (state) { this.cur.started = true; this.cur.startT = t; }
      this._setStatus('listening');
      return;
    }
    if (state === this.lastState) return; // ignore non-transitions

    const dur = t - this.lastEdgeT;
    if (this.lastState === true) this._pulse(dur, t); // an ON segment just ended
    else this._gap(dur, t);                           // an OFF segment just ended

    this.lastState = state;
    this.lastEdgeT = t;
    if (state === true) this.emittedThisGap = false; // a new pulse begins
  }

  _pulse(dur, t) {
    const ms = Math.round(dur);
    if (dur < this.timing.minPulseMs) {
      // too short to count, but still report it so the raw log shows the noise
      this.onEvent({ kind: 'on', t, durationMs: ms, class: 'ignored' });
      return;
    }
    if (!this.cur.started) { this.cur.started = true; this.cur.startT = t; }
    const long = dur >= this.timing.onLongThresholdMs;
    if (long) { this.cur.tens++; this.cur.anyLong = true; }
    else { this.cur.units++; }
    this.cur.pulses++;
    this.cur.durations.push(ms);
    this.onEvent({ kind: 'on', t, durationMs: ms, class: long ? 'long' : 'short' });
    this._setStatus('listening');
  }

  _gap(dur, t) {
    const ms = Math.round(dur);
    const codeGap = dur >= this.timing.interCodeGapMs;
    this.onEvent({ kind: 'off', t, durationMs: ms, class: codeGap ? 'code-gap' : 'gap' });
    if (codeGap) this._emit();
  }

  _emit() {
    if (this.emittedThisGap) return;
    const c = this.cur;
    const code = c.tens * 10 + c.units;
    // Decode any non-empty pattern into a number and let the vehicle's code table
    // decide whether it's real. This naturally handles both leading-long codes
    // (4 long + 9 short = 49) and units-only single-digit codes (Honda: 3 short = 3);
    // numbers that aren't codes for the selected car get filtered upstream.
    if (c.started && code > 0) {
      this.onCode({ code, tens: c.tens, units: c.units, pulses: c.pulses, durations: c.durations });
      this.onEvent({ kind: 'code', t: this.lastEdgeT, code, tens: c.tens, units: c.units });
    }
    this.emittedThisGap = true;
    this._newCode(this.lastEdgeT);
  }

  // Drive this every animation frame so an end-of-code (long OFF) and the
  // "no codes" heartbeat get detected even when no new edge arrives.
  tick(now) {
    if (this.lastState === false && this.cur.started && !this.emittedThisGap) {
      if (now - this.lastEdgeT >= this.timing.interCodeGapMs) this._emit();
    }
    if (
      this.cur.started &&
      !this.cur.anyLong &&
      this.cur.pulses >= 6 &&
      now - this.cur.startT >= this.timing.heartbeatMs
    ) {
      this._setStatus('normal');
      this._newCode(now);
    }
  }

  _setStatus(s) {
    if (s !== this._status) {
      this._status = s;
      this.onStatus(s);
    }
  }
}
