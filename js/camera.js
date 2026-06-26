// Camera lifecycle: getUserMedia, the rear-facing video stream, and a per-frame
// callback. It knows nothing about flash codes — it just hands out a timestamp
// per frame. Use requestVideoFrameCallback (precise capture time) when available,
// falling back to requestAnimationFrame.

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this._cb = null;
    this._raf = null;
    this.onLost = null; // called if the device ends the track after start
  }

  async start() {
    // Distinguish the failure modes so the status line tells you exactly what's wrong.
    if (!window.isSecureContext) {
      throw new Error(
        `Insecure context (${location.origin}). The browser hides the camera here. ` +
        `On Android Chrome add this EXACT origin to chrome://flags → "Insecure origins treated as secure", ` +
        `or use https/localhost.`,
      );
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser does not expose getUserMedia.');
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' }, // rear camera; "ideal" so laptops still work
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 60 },
        },
      });
    } catch (e) {
      if (e.name === 'NotAllowedError') throw new Error('Camera permission denied — allow it for this site and retry.');
      if (e.name === 'NotFoundError') throw new Error('No camera found on this device.');
      if (e.name === 'NotReadableError') throw new Error('Camera is busy in another app.');
      throw e;
    }
    this.video.srcObject = this.stream;
    this.video.setAttribute('playsinline', '');
    this.video.muted = true;
    await this.video.play();

    // Report if the device later yanks the camera (power/permission/another app).
    const track = this.stream.getVideoTracks()[0];
    track?.addEventListener('ended', () => this.onLost?.('the device ended the camera track'));

    // NOTE: we intentionally do NOT auto-lock exposure. Manual exposure/focus/
    // white-balance via applyConstraints stops the camera track on many Android
    // devices (camera opens, then closes after ~1s). The detector's adaptive
    // threshold compensates for auto-exposure instead. _tryLockExposure() is kept
    // for an optional, user-triggered toggle later.
  }

  // Auto-exposure fights blink detection (it darkens the frame when the light
  // turns on). Lock exposure/white-balance/focus where the browser supports it;
  // elsewhere we rely on the adaptive threshold in the detector.
  async _tryLockExposure() {
    const track = this.stream?.getVideoTracks?.()[0];
    if (!track?.getCapabilities) return;
    try {
      const caps = track.getCapabilities();
      const advanced = [];
      if (caps.exposureMode?.includes('manual')) advanced.push({ exposureMode: 'manual' });
      if (caps.whiteBalanceMode?.includes('manual')) advanced.push({ whiteBalanceMode: 'manual' });
      if (caps.focusMode?.includes('manual')) advanced.push({ focusMode: 'manual' });
      if (advanced.length) await track.applyConstraints({ advanced });
    } catch {
      /* not supported on this device/browser — adaptive threshold handles it */
    }
  }

  onFrame(cb) {
    this._cb = cb;
    const v = this.video;
    // The timestamp MUST share one clock with the decoder's watchdog (which ticks
    // on performance.now()). The rVFC/rAF `now` argument is a DOMHighResTimeStamp
    // on exactly that timeline — use it. (meta.mediaTime is a different origin and
    // made the watchdog believe a code-gap had already elapsed after every flash.)
    if (v.requestVideoFrameCallback) {
      const step = (now) => {
        if (!this._cb) return; // stopped
        this._cb(now);
        v.requestVideoFrameCallback(step);
      };
      v.requestVideoFrameCallback(step);
    } else {
      const step = (now) => {
        if (!this._cb) return;
        this._cb(now);
        this._raf = requestAnimationFrame(step);
      };
      this._raf = requestAnimationFrame(step);
    }
  }

  stop() {
    this._cb = null;
    if (this._raf) cancelAnimationFrame(this._raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
