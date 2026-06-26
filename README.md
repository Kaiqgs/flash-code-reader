# Flash Code Reader

A tiny, no-auth web app that reads a car's diagnostic **flash codes** (blink codes)
through the camera and decodes the blink pattern into a code number. Plain
HTML/CSS/JS — nothing is uploaded, everything runs on your device.

Currently ships with one vehicle: **Mitsubishi Pajero V78W (4M41 3.2 DiD)**. More
makes/models are just extra entries in `js/codes.js`.

## How it works

```
camera ──► sampler ──► detector ──► decoder ──► codes.js (descriptions)
(frames)  (ROI luma)  (ON/OFF      (blink       (code -> meaning)
                       edges)       timing)
```

Each stage is independent. The decoder only sees abstract ON/OFF edges, so the
same decoder is reused by the **manual tap** mode — and the camera path could be
swapped for OpenCV later without touching it. (We use vanilla canvas: the signal
is brightness-over-time, which doesn't need computer vision.)

For the Pajero, Mitsubishi's scheme is pulse-width: **long flash = tens digit,
short flash = units digit** (e.g. 4 long + 9 short = code 49, overboost).

## Running it

The camera needs a **secure context** — `https://` or `localhost`. Opening
`index.html` as a `file://` won't work.

```bash
cd flash_code
python3 -m http.server 8000
# then open http://localhost:8000
```

To use it on a phone, serve over https (e.g. a tunnel like `cloudflared tunnel`,
or host on GitHub Pages / Netlify / Cloudflare Pages).

## Using it

1. Pick the vehicle.
2. **Camera mode:** press Start, drag the box onto the blinking Check Engine
   light, adjust ROI size. Watch the brightness meter track the blinks.
3. **Manual tap mode:** if lighting is bad, hold the button while the light is
   ON, release when OFF — same decoder, no camera.
4. Codes appear with descriptions. A code seen twice is marked **confirmed**
   (the signal loops, so real codes repeat).

Tips: small ROI tight on the light works best (less for auto-exposure to fight).
Use Recalibrate after big lighting changes.
