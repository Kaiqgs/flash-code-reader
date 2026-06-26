// Turns a stream of luminance samples into clean ON/OFF edge events.
//
// It auto-calibrates: a running min/max (with slow decay toward the current
// value) tracks the dark/lit levels, so it adapts to ambient light and slow
// exposure drift without any fixed threshold. A Schmitt trigger (separate
// hi/lo thresholds) plus a minimum-pulse debounce keeps it from chattering.
//
// It is deliberately ignorant of flash-code semantics — it only answers
// "did the light just turn on or off, and when". That keeps it swappable for an
// OpenCV-tracked source later without touching the decoder.

export class EdgeDetector {
  constructor({ margin = 0.18, minPulseMs = 80, decay = 0.15, minContrast = 12 } = {}) {
    this.margin = margin;
    this.minPulseMs = minPulseMs;
    this.decay = decay;
    this.minContrast = minContrast;
    this.reset();
  }

  reset() {
    this.min = 255;
    this.max = 0;
    this.state = false;
    this.lastEdgeT = -Infinity;
    this.threshold = null;
    this.span = 0;
    this.luma = 0;
  }

  // Returns { state, t } on a transition, otherwise null.
  process(luma, t) {
    this.luma = luma;
    // Capture new extremes instantly; relax slowly back toward the current value.
    this.min = Math.min(this.min + this.decay, luma);
    this.max = Math.max(this.max - this.decay, luma);
    const span = this.max - this.min;
    this.span = span;

    if (span < this.minContrast) return null; // too flat to be a real blink

    const mid = (this.min + this.max) / 2;
    this.threshold = mid;
    const hi = mid + span * this.margin;
    const lo = mid - span * this.margin;

    if (!this.state && luma > hi && t - this.lastEdgeT >= this.minPulseMs) {
      this.state = true;
      this.lastEdgeT = t;
      return { state: true, t };
    }
    if (this.state && luma < lo && t - this.lastEdgeT >= this.minPulseMs) {
      this.state = false;
      this.lastEdgeT = t;
      return { state: false, t };
    }
    return null;
  }
}
