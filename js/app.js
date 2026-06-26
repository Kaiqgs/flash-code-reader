// Wiring + UI. Connects a frame source (camera ROI sampler, or manual tap) to
// the edge detector and the flash-code decoder, and renders results. All the
// real logic lives in the modules; this file is just glue and DOM.

import { VEHICLES } from './codes.js';
import { Camera } from './camera.js';
import { RoiSampler } from './sampler.js';
import { EdgeDetector } from './detector.js';
import { FlashDecoder } from './decoder.js';

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const el = {
  make: $('make'),
  video: $('video'),
  roi: $('roi'),
  start: $('start'),
  stop: $('stop'),
  recalibrate: $('recalibrate'),
  size: $('size'),
  meterFill: $('meter-fill'),
  meterMark: $('meter-mark'),
  state: $('state'),
  debug: $('debug'),
  status: $('status'),
  codes: $('codes'),
  clear: $('clear'),
  howto: $('howto'),
  modeCamera: $('mode-camera'),
  modeTap: $('mode-tap'),
  camPanel: $('cam-panel'),
  tapPanel: $('tap-panel'),
  tap: $('tap'),
  tabResults: $('tab-results'),
  tabDetailed: $('tab-detailed'),
  viewResults: $('view-results'),
  viewDetailed: $('view-detailed'),
  copyLog: $('copy-log'),
  logSummary: $('log-summary'),
  log: $('log'),
};

let camera = null;
let sampler = null;
let detector = null;
let decoder = null;
let running = false;
let tickRaf = null;
const tally = new Map(); // code -> { count }
let roiFrac = { cx: 0.5, cy: 0.5, w: 0.3, h: 0.3 };

// Raw timing log — accumulates every ON/OFF interval until "Clear results".
const logLines = [];
const stats = { long: [], short: [], gap: [], 'code-gap': [] };
let logT0 = null;

const vehicle = () => VEHICLES.find((v) => v.id === el.make.value) || VEHICLES[0];

// ---- vehicle setup -------------------------------------------------------
function buildVehicleOptions() {
  for (const v of VEHICLES) {
    const opt = document.createElement('option');
    opt.value = v.id;
    opt.textContent = v.label;
    el.make.appendChild(opt);
  }
  applyVehicle();
}

function applyVehicle() {
  el.howto.textContent = vehicle().howTo;
  buildDecoder();
  tally.clear();
  renderCodes();
}

function buildDecoder() {
  decoder = new FlashDecoder(vehicle().timing, {
    onCode: handleCode,
    onStatus: handleStatus,
    onEvent: handleEvent,
  });
}

// ---- results -------------------------------------------------------------
function handleCode({ code }) {
  // The code table is the authority on what's a real code for this car. Numbers
  // that aren't in it (e.g. units-only noise on the Pajero) are ignored here —
  // they still show in the Detailed log, flagged "not in table".
  if (vehicle().codes[code] === undefined) return;
  const entry = tally.get(code) || { count: 0 };
  entry.count++;
  tally.set(code, entry);
  renderCodes();
}

function handleStatus(s) {
  const map = {
    listening: 'Listening for flashes…',
    normal: 'No codes — steady blink (system normal)',
  };
  el.status.textContent = map[s] || s;
}

function renderCodes() {
  const v = vehicle();
  const items = [...tally.entries()].sort((a, b) => b[1].count - a[1].count);
  el.codes.innerHTML = '';
  if (!items.length) {
    el.codes.innerHTML = '<li class="empty">No codes detected yet.</li>';
    return;
  }
  for (const [code, info] of items) {
    const li = document.createElement('li');
    const desc = v.codes[code] || 'Unknown code for this model';
    const confirmed = info.count >= 2;
    li.className = confirmed ? 'confirmed' : '';
    li.innerHTML =
      `<span class="code">${code}</span>` +
      `<span class="desc">${desc}</span>` +
      `<span class="count">x${info.count} ${confirmed ? 'confirmed' : 'tentative'}</span>`;
    el.codes.appendChild(li);
  }
}

// ---- detailed timing log -------------------------------------------------
// Uses an app-side clock for the "+t" column so timestamps stay monotonic even
// when the camera's media timeline resets between start/stop. Interval durations
// come straight from the decoder.
function handleEvent(ev) {
  const now = performance.now();
  if (logT0 == null) logT0 = now;
  const rel = ((now - logT0) / 1000).toFixed(2).padStart(7, ' ');

  let line;
  if (ev.kind === 'code') {
    const known = vehicle().codes[ev.code] !== undefined;
    const tag = known ? '' : '  — not in table, ignored';
    line = `         <span class="ev-code">&gt;&gt;&gt; CODE ${ev.code}  (${ev.tens} long + ${ev.units} short)${tag}</span>`;
  } else {
    const dir = ev.kind === 'on' ? 'ON ' : 'OFF';
    const dur = String(ev.durationMs).padStart(5, ' ');
    const cls =
      ev.class === 'long' ? `<span class="ev-long">${ev.class}</span>`
      : ev.class === 'ignored' ? `<span class="ev-ignored">${ev.class}</span>`
      : ev.class;
    line = `+${rel}s  ${dir} ${dur}ms  ${cls}`;
    if (stats[ev.class]) stats[ev.class].push(ev.durationMs);
  }

  logLines.push(line);
  el.log.innerHTML = logLines.join('\n');
  el.log.scrollTop = el.log.scrollHeight;
  updateSummary();
}

function band(arr) {
  if (!arr.length) return '0';
  const s = [...arr].sort((a, b) => a - b);
  const med = s[s.length >> 1];
  return `${s.length} (${s[0]}/${med}/${s[s.length - 1]})`;
}

function summaryText() {
  return (
    `longs ${band(stats.long)} · shorts ${band(stats.short)} · ` +
    `gaps ${band(stats.gap)} · code-gaps ${band(stats['code-gap'])}  [n (min/med/max ms)]`
  );
}

function updateSummary() {
  el.logSummary.textContent = logLines.length ? summaryText() : 'No events yet.';
}

function clearLog() {
  logLines.length = 0;
  for (const k in stats) stats[k].length = 0;
  logT0 = null;
  el.log.textContent =
    'Every ON/OFF interval is timed here while listening, until you press “Clear results”.';
  updateSummary();
}

function logText() {
  const v = vehicle();
  const t = v.timing;
  const header = [
    'Flash Code Reader — raw timing log',
    `vehicle: ${v.label}`,
    `thresholds: onLongThresholdMs=${t.onLongThresholdMs} interCodeGapMs=${t.interCodeGapMs} minPulseMs=${t.minPulseMs}`,
    `summary: ${summaryText()}`,
    'legend: +t = seconds since first event; then ON/OFF, duration, class',
    '----',
  ].join('\n');
  // strip the html spans for a clean paste-back
  const body = logLines.join('\n').replace(/<[^>]+>/g, '').replace(/&gt;/g, '>');
  return `${header}\n${body}`;
}

el.tabResults.addEventListener('click', () => switchView('results'));
el.tabDetailed.addEventListener('click', () => switchView('detailed'));
function switchView(view) {
  const detailed = view === 'detailed';
  el.viewResults.hidden = detailed;
  el.viewDetailed.hidden = !detailed;
  el.tabResults.classList.toggle('active', !detailed);
  el.tabDetailed.classList.toggle('active', detailed);
}

el.copyLog.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(logText());
    el.copyLog.textContent = 'Copied!';
    setTimeout(() => (el.copyLog.textContent = 'Copy log'), 1200);
  } catch {
    el.copyLog.textContent = 'Select & copy manually';
  }
});

// ---- ROI box -------------------------------------------------------------
function layoutRoi() {
  el.roi.style.width = roiFrac.w * 100 + '%';
  el.roi.style.height = roiFrac.h * 100 + '%';
  el.roi.style.left = (roiFrac.cx - roiFrac.w / 2) * 100 + '%';
  el.roi.style.top = (roiFrac.cy - roiFrac.h / 2) * 100 + '%';
  sampler?.setRoi(roiFrac);
}

let dragging = false;
let dragOff = { x: 0, y: 0 };
el.roi.addEventListener('pointerdown', (e) => {
  dragging = true;
  el.roi.setPointerCapture(e.pointerId);
  const r = el.video.getBoundingClientRect();
  dragOff.x = e.clientX - (r.left + roiFrac.cx * r.width);
  dragOff.y = e.clientY - (r.top + roiFrac.cy * r.height);
});
el.roi.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const r = el.video.getBoundingClientRect();
  roiFrac.cx = clamp((e.clientX - dragOff.x - r.left) / r.width, roiFrac.w / 2, 1 - roiFrac.w / 2);
  roiFrac.cy = clamp((e.clientY - dragOff.y - r.top) / r.height, roiFrac.h / 2, 1 - roiFrac.h / 2);
  layoutRoi();
});
el.roi.addEventListener('pointerup', () => { dragging = false; });
el.size.addEventListener('input', () => {
  const s = +el.size.value / 100;
  roiFrac.w = s;
  roiFrac.h = s;
  roiFrac.cx = clamp(roiFrac.cx, s / 2, 1 - s / 2);
  roiFrac.cy = clamp(roiFrac.cy, s / 2, 1 - s / 2);
  layoutRoi();
});

// ---- session control -----------------------------------------------------
async function start() {
  try {
    detector = new EdgeDetector({ minPulseMs: vehicle().timing.minPulseMs });
    buildDecoder();
    sampler = new RoiSampler(el.video);
    sampler.setRoi(roiFrac);
    camera = new Camera(el.video);
    camera.onLost = (why) => {
      el.status.textContent = 'Camera lost: ' + why + '.';
      stop();
    };
    await camera.start();

    running = true;
    el.start.disabled = true;
    el.stop.disabled = false;
    el.recalibrate.disabled = false;
    layoutRoi();
    camera.onFrame(onFrame);
    startTickLoop();
    handleStatus('listening');
  } catch (e) {
    el.status.textContent = 'Error: ' + e.message;
  }
}

function onFrame(t) {
  try {
    const luma = sampler.sample();
    if (luma == null) return;
    const edge = detector.process(luma, t);
    if (edge) decoder.pushEdge(edge);
    updateMeter(luma);
  } catch (e) {
    el.debug.textContent = 'Frame error: ' + e.message;
  }
}

function startTickLoop() {
  const step = () => {
    if (!running) return;
    decoder.tick(performance.now());
    tickRaf = requestAnimationFrame(step);
  };
  tickRaf = requestAnimationFrame(step);
}

function stop() {
  running = false;
  if (tickRaf) cancelAnimationFrame(tickRaf);
  camera?.stop();
  el.start.disabled = false;
  el.stop.disabled = true;
  el.recalibrate.disabled = true;
  el.status.textContent = 'Idle';
}

function updateMeter(luma) {
  el.meterFill.style.width = clamp((luma / 255) * 100, 0, 100) + '%';
  if (detector?.threshold != null) {
    el.meterMark.style.left = clamp((detector.threshold / 255) * 100, 0, 100) + '%';
  }
  el.state.textContent = detector?.state ? 'ON' : 'OFF';
  el.state.className = 'badge ' + (detector?.state ? 'on' : 'off');
  el.debug.textContent =
    `luma ${luma.toFixed(0)}  ·  span ${detector?.span.toFixed(0) ?? 0}` +
    (detector?.span < detector?.minContrast ? '  ·  (low contrast — aim at the light / lock exposure)' : '');
}

el.start.addEventListener('click', start);
el.stop.addEventListener('click', stop);
el.recalibrate.addEventListener('click', () => detector?.reset());
el.clear.addEventListener('click', () => {
  tally.clear();
  renderCodes();
  clearLog();
  decoder?.reset();
});
el.make.addEventListener('change', applyVehicle);

// ---- manual tap mode -----------------------------------------------------
function setMode(mode) {
  const tap = mode === 'tap';
  el.camPanel.hidden = tap;
  el.tapPanel.hidden = !tap;
  if (tap) {
    stop();           // release the camera
    buildDecoder();   // fresh decoder for the tap session
    running = true;
    startTickLoop();
    handleStatus('listening');
  } else {
    running = false;
    if (tickRaf) cancelAnimationFrame(tickRaf);
  }
}
el.modeCamera.addEventListener('change', () => setMode('camera'));
el.modeTap.addEventListener('change', () => setMode('tap'));

el.tap.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  el.tap.classList.add('down');
  decoder?.pushEdge({ state: true, t: performance.now() });
});
const tapUp = () => {
  el.tap.classList.remove('down');
  decoder?.pushEdge({ state: false, t: performance.now() });
};
el.tap.addEventListener('pointerup', tapUp);
el.tap.addEventListener('pointercancel', tapUp);

// ---- boot ----------------------------------------------------------------
buildVehicleOptions();
renderCodes();
el.debug.textContent = window.isSecureContext
  ? 'Secure context OK — aim the box at the light and press Start.'
  : `⚠ Insecure context (${location.origin}). The browser blocks the camera here — ` +
    `whitelist this exact origin in chrome://flags, or use https/localhost.`;
