// Averages the luminance of a rectangular region of interest (ROI) in the current
// video frame. The ROI is stored as fractions of the frame (0..1), so it is
// independent of the displayed size. Copies only the ROI into a tiny canvas and
// reads that back — cheap enough to run every frame.

export class RoiSampler {
  constructor(video, sampleSize = 48) {
    this.video = video;
    this.size = sampleSize;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.roi = { cx: 0.5, cy: 0.5, w: 0.3, h: 0.3 };
  }

  setRoi(roi) {
    Object.assign(this.roi, roi);
  }

  // Returns mean luminance 0..255, or null if no frame is ready yet.
  sample() {
    const v = this.video;
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    if (!vw || !vh) return null;

    const w = this.roi.w * vw;
    const h = this.roi.h * vh;
    const sx = this.roi.cx * vw - w / 2;
    const sy = this.roi.cy * vh - h / 2;

    this.ctx.drawImage(v, sx, sy, w, h, 0, 0, this.size, this.size);
    const data = this.ctx.getImageData(0, 0, this.size, this.size).data;

    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      // Rec. 709 luma
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    return sum / (data.length / 4);
  }
}
