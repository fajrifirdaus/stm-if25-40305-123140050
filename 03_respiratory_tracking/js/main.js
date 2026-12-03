import { DEFAULTS } from './config.js';
import { processWindow, median } from './dsp.js';
import { PoseTracker } from './trackerB.js';
import { loadOpenCV, ClassicTracker } from './trackerA.js';

const $ = (id) => document.getElementById(id);
const cfg = structuredClone(DEFAULTS);
const PW = 320, PH = 240; // resolusi proses Metode A

const video = $('video'), overlay = $('overlay'), octx = overlay.getContext('2d');
const proc = document.createElement('canvas'); proc.width = PW; proc.height = PH;
const pctx = proc.getContext('2d', { willReadFrequently: true });

let method = 'A', running = false, poseTracker = null, classic = null, cvReady = null;
let ts = [], ys = [], t0 = null, lastGoodT = 0;
let bpmHist = [], lastProc = 0, lastEst = 0, result = null;
let frameTimes = [];
let recording = false, rec = [];

// ---------- UI helper ----------
function setState(text, cls = '') { const e = $('state'); e.textContent = text; e.className = 'state ' + cls; }
function setOverlayMsg(text) { const e = $('statusOverlay'); e.textContent = text; e.style.display = text ? 'block' : 'none'; }

function resetSignal() {
  ts = []; ys = []; bpmHist = []; result = null; t0 = null;
  $('bpm').textContent = '--'; $('quality').textContent = '--'; $('dur').textContent = '0';
  setState(running ? 'Mengumpulkan data...' : 'Menunggu kamera', 'warn');
  drawChart(null);
}

// ---------- Pemilihan metode ----------
async function setMethod(m) {
  method = m;
  $('btnA').classList.toggle('active', m === 'A');
  $('btnB').classList.toggle('active', m === 'B');
  $('tipA').hidden = m !== 'A';
  document.querySelectorAll('.onlyA').forEach((e) => (e.style.opacity = m === 'A' ? 1 : 0.4));
  resetSignal();
  if (poseTracker) poseTracker.reset();
  if (classic) classic.reset();
  if (running) await ensureTracker();
}

async function ensureTracker() {
  if (method === 'B' && !poseTracker) {
    setOverlayMsg('Memuat model pose...');
    poseTracker = new PoseTracker(); await poseTracker.init();
  }
  if (method === 'A' && !classic) {
    setOverlayMsg('Memuat OpenCV.js...');
    cvReady = cvReady || loadOpenCV();
    const cv = await cvReady;
    classic = new ClassicTracker(cv, PW, PH); await classic.init();
  }
  setOverlayMsg('');
}

$('btnA').onclick = () => setMethod('A');
$('btnB').onclick = () => setMethod('B');

// ---------- Kamera ----------
$('btnStart').onclick = async () => {
  if (running) return stop();
  try {
    $('btnStart').disabled = true;
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false });
    video.srcObject = stream; await video.play();
    overlay.width = video.videoWidth; overlay.height = video.videoHeight;
    running = true; $('btnStart').textContent = 'Hentikan kamera'; $('btnStart').disabled = false;
    resetSignal();
    await ensureTracker();
    requestAnimationFrame(loop);
  } catch (e) {
    $('btnStart').disabled = false;
    setOverlayMsg('Kamera/model gagal: ' + (e.message || e.name) + '. Pastikan izin kamera diberikan dan halaman dibuka lewat HTTPS.');
    console.error(e);
  }
};

function stop() {
  running = false;
  const s = video.srcObject; if (s) s.getTracks().forEach((t) => t.stop());
  video.srcObject = null; $('btnStart').textContent = 'Mulai kamera';
  octx.clearRect(0, 0, overlay.width, overlay.height);
  setState('Kamera dihentikan', 'warn'); setOverlayMsg('Tekan "Mulai kamera".');
}

// ---------- Loop utama ----------
let busy = false;
async function loop() {
  if (!running) return;
  requestAnimationFrame(loop);
  if (busy || video.readyState < 2) return;
  busy = true;
  try { frame(); } catch (e) { console.error(e); } finally { busy = false; }
}

function frame() {
  const now = performance.now() / 1000;
  if (t0 === null) t0 = now;
  const tt = now - t0;
  frameTimes.push(now); while (frameTimes.length && frameTimes[0] < now - 2) frameTimes.shift();
  if (frameTimes.length > 3) $('fps').textContent = ((frameTimes.length - 1) / (now - frameTimes[0])).toFixed(0);

  let r;
  if (method === 'B') {
    if (!poseTracker) return;
    r = poseTracker.step(video, now);
  } else {
    if (!classic) return;
    pctx.drawImage(video, 0, 0, PW, PH);
    r = classic.step(pctx, cfg);
  }
  drawOverlay(r);

  if (r.ok) {
    ts.push(tt); ys.push(r.y); lastGoodT = tt;
    if (recording) rec.push([tt, r.y]);
    const keep = cfg.winSec + 3;
    while (ts.length && ts[0] < tt - keep) { ts.shift(); ys.shift(); }
  } else if (tt - lastGoodT > cfg.maxGapSec && ts.length) {
    ts = []; ys = []; bpmHist = []; result = null; // celah terlalu lama: mulai ulang
    $('bpm').textContent = '--';
  }

  if (!r.ok) {
    const msg = { pose: 'Tubuh tidak terdeteksi. Mundur sedikit agar kepala dan bahu terlihat.',
      bahu: 'Bahu tidak terlihat penuh. Pastikan kedua bahu masuk bingkai.',
      wajah: 'Wajah tidak ditemukan. Hadap kamera, atau tarik di video untuk memilih ROI bahu manual.',
      fitur: 'Titik fitur di ROI kurang. Perbaiki cahaya atau pilih ROI manual.' }[r.reason] || 'Menunggu data...';
    setOverlayMsg(msg);
  } else setOverlayMsg('');

  // proses jendela tiap 0.5 s
  if (now - lastProc > 0.5 && ts.length > 20) {
    lastProc = now;
    const wStart = ts[ts.length - 1] - cfg.winSec;
    let i0 = 0; while (i0 < ts.length - 10 && ts[i0] < wStart) i0++;
    result = processWindow(ts.slice(i0), ys.slice(i0), cfg);
    $('dur').textContent = result.dur.toFixed(0);
    updateEstimate(now);
    drawChart(result); drawSpec(result);
  }
}

function updateEstimate(now) {
  const r = result;
  if (!r.ok) return;
  if (r.dur < cfg.minSec) { setState(`Mengumpulkan data... ${r.dur.toFixed(0)}/${cfg.minSec} s`, 'warn'); return; }
  $('quality').textContent = r.quality.toFixed(2);
  if (now - lastEst < cfg.updateSec) return;
  lastEst = now;
  if (r.motion) { setState('Gerakan besar terdeteksi. Diam sejenak; angka ditahan.', 'bad'); return; }
  if (!(r.bpm > 0) || r.quality < cfg.minQuality) { setState('Sinyal lemah. Angka belum diperbarui.', 'warn'); return; }
  bpmHist.push(r.bpm); if (bpmHist.length > cfg.medianN) bpmHist.shift();
  $('bpm').textContent = median(bpmHist).toFixed(0);
  setState('Mengukur', 'ok');
}

// ---------- Gambar overlay video ----------
function drawOverlay(r) {
  const w = overlay.width, h = overlay.height;
  octx.clearRect(0, 0, w, h);
  if (method === 'B' && r.pts) {
    octx.fillStyle = '#3fb8af'; octx.strokeStyle = '#3fb8af'; octx.lineWidth = 2;
    octx.beginPath(); octx.moveTo(r.pts[0].x, r.pts[0].y); octx.lineTo(r.pts[1].x, r.pts[1].y); octx.stroke();
    for (const p of r.pts) { octx.beginPath(); octx.arc(p.x, p.y, 7, 0, 7); octx.fill(); }
  }
  if (method === 'A') {
    const sx = w / PW, sy = h / PH;
    if (r.face && !classic.manual) { octx.strokeStyle = '#8ea0b3'; octx.lineWidth = 1; octx.strokeRect(r.face.x * sx, r.face.y * sy, r.face.w * sx, r.face.h * sy); }
    if (r.roi) { octx.strokeStyle = '#4aa3ff'; octx.lineWidth = 2; octx.strokeRect(r.roi.x * sx, r.roi.y * sy, r.roi.w * sx, r.roi.h * sy); }
    if (r.pts) { octx.fillStyle = '#ffd54a'; for (const p of r.pts) { octx.beginPath(); octx.arc(p.x * sx, p.y * sy, 3, 0, 7); octx.fill(); } }
    if (dragging) { octx.strokeStyle = '#fff'; octx.setLineDash([5, 4]); octx.strokeRect(dragRect().x * sx, dragRect().y * sy, dragRect().w * sx, dragRect().h * sy); octx.setLineDash([]); }
  }
}

// ---------- ROI manual (Metode A) ----------
let dragging = false, dStart = null, dCur = null;
const toTracker = (e) => { const b = overlay.getBoundingClientRect(); return { x: (1 - (e.clientX - b.left) / b.width) * PW, y: ((e.clientY - b.top) / b.height) * PH }; };
const dragRect = () => ({ x: Math.min(dStart.x, dCur.x), y: Math.min(dStart.y, dCur.y), w: Math.abs(dStart.x - dCur.x), h: Math.abs(dStart.y - dCur.y) });
overlay.addEventListener('pointerdown', (e) => { if (method !== 'A') return; dragging = true; dStart = dCur = toTracker(e); overlay.setPointerCapture(e.pointerId); });
overlay.addEventListener('pointermove', (e) => { if (dragging) dCur = toTracker(e); });
overlay.addEventListener('pointerup', () => {
  if (!dragging) return; dragging = false;
  const r = dragRect();
  if (r.w > 30 && r.h > 12 && classic) { classic.setManualROI(r); resetSignal(); }
});
overlay.addEventListener('dblclick', () => { if (classic) { classic.clearManual(); resetSignal(); } });

// ---------- Grafik ----------
const chart = $('chart'), cctx = chart.getContext('2d');
function drawChart(r) {
  const W = chart.width, H = chart.height;
  cctx.clearRect(0, 0, W, H);
  cctx.strokeStyle = '#2a3644'; cctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) { cctx.beginPath(); cctx.moveTo(0, (H * i) / 4); cctx.lineTo(W, (H * i) / 4); cctx.stroke(); }
  if (!r || !r.ok) { cctx.fillStyle = '#8ea0b3'; cctx.font = '14px sans-serif'; cctx.fillText('Menunggu data...', 12, 24); return; }
  const line = (x, color, lw) => {
    let lo = Infinity, hi = -Infinity; for (const v of x) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const span = hi - lo || 1; cctx.strokeStyle = color; cctx.lineWidth = lw; cctx.beginPath();
    for (let i = 0; i < x.length; i++) {
      const px = (i / (cfg.winSec * r.fs)) * W + (W - (x.length / (cfg.winSec * r.fs)) * W);
      const py = H - 10 - ((x[i] - lo) / span) * (H - 20);
      i ? cctx.lineTo(px, py) : cctx.moveTo(px, py);
    }
    cctx.stroke();
  };
  line(r.detr, '#6b7b8c', 1.2);
  line(r.filt, '#3fb8af', 2);
  if (r.peaks) {
    let lo = Infinity, hi = -Infinity; for (const v of r.filt) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    cctx.fillStyle = '#f0b429';
    for (const i of r.peaks) { const px = (i / (cfg.winSec * r.fs)) * W + (W - (r.filt.length / (cfg.winSec * r.fs)) * W); cctx.beginPath(); cctx.arc(px, H - 10 - ((r.filt[i] - lo) / (hi - lo || 1)) * (H - 20), 4, 0, 7); cctx.fill(); }
  }
}

const spec = $('spec'), sctx = spec.getContext('2d');
function drawSpec(r) {
  const W = spec.width, H = spec.height;
  sctx.clearRect(0, 0, W, H);
  if (!r || !r.freqs) return;
  const fMax = 1.0;
  let pk = 0; for (let k = 0; k < r.freqs.length; k++) if (r.freqs[k] <= fMax) pk = Math.max(pk, r.power[k]);
  sctx.fillStyle = 'rgba(63,184,175,.25)';
  sctx.beginPath(); sctx.moveTo(0, H);
  for (let k = 0; k < r.freqs.length && r.freqs[k] <= fMax; k++) sctx.lineTo((r.freqs[k] / fMax) * W, H - 4 - (r.power[k] / (pk || 1)) * (H - 14));
  sctx.lineTo(W, H); sctx.fill();
  sctx.strokeStyle = '#3fb8af'; sctx.stroke();
  sctx.strokeStyle = '#f0b429'; sctx.setLineDash([4, 4]);
  for (const f of cfg.band) { sctx.beginPath(); sctx.moveTo((f / fMax) * W, 0); sctx.lineTo((f / fMax) * W, H); sctx.stroke(); }
  sctx.setLineDash([]); sctx.fillStyle = '#8ea0b3'; sctx.font = '11px sans-serif';
  for (const f of [0.2, 0.4, 0.6, 0.8]) sctx.fillText((f * 60).toFixed(0) + '/mnt', (f / fMax) * W - 14, H - 2);
}

// ---------- Pengaturan pemrosesan sinyal ----------
const bind = (id, fn) => $(id).addEventListener('change', () => { fn($(id)); lastProc = 0; bpmHist = []; });
bind('cResample', (e) => (cfg.use.resample = e.checked));
bind('cDetrend', (e) => (cfg.use.detrend = e.checked));
bind('cBand', (e) => (cfg.use.bandpass = e.checked));
bind('cSmooth', (e) => (cfg.use.smooth = e.checked));
bind('fLo', (e) => (cfg.band[0] = +e.value));
bind('fHi', (e) => (cfg.band[1] = +e.value));
bind('win', (e) => (cfg.winSec = +e.value));
bind('est', (e) => (cfg.estimator = e.value));
bind('cClahe', (e) => (cfg.useCLAHE = e.checked));

// ---------- Rekam sinyal (hanya angka y(t)) ----------
$('btnRec').onclick = () => {
  if (!recording) { recording = true; rec = []; $('btnRec').textContent = 'Berhenti & unduh'; $('recInfo').textContent = 'merekam...'; return; }
  recording = false; $('btnRec').textContent = 'Rekam sinyal y(t)';
  const blob = new Blob([JSON.stringify({ method, cfg, samples: rec })], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `rekaman_${method}_${Date.now()}.json`; a.click();
  $('recInfo').textContent = `${rec.length} sampel diunduh`;
};

drawChart(null);
setMethod('A');
// untuk debugging/uji
window.__app = { cfg, get result() { return result; }, get method() { return method; } };
