// Pemrosesan sinyal: resampling, detrend, band-pass, penghalus, estimasi laju napas.
// Fungsi murni tanpa DOM, jadi bisa diuji terpisah.

// ---------- Resampling linear ke laju tetap ----------
export function resample(ts, ys, fs, t0, t1) {
  const n = Math.floor((t1 - t0) * fs) + 1;
  const out = new Float64Array(Math.max(n, 0));
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + i / fs;
    while (j < ts.length - 2 && ts[j + 1] < t) j++;
    const ta = ts[j], tb = ts[j + 1];
    const a = Math.min(1, Math.max(0, (t - ta) / (tb - ta || 1)));
    out[i] = ys[j] + (ys[j + 1] - ys[j]) * a;
  }
  return out;
}

// ---------- Moving average terpusat (tepi: jendela menyempit) ----------
export function movingAverage(x, w) {
  const n = x.length, half = Math.max(1, Math.floor(w / 2));
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + x[i];
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n - 1, i + half);
    out[i] = (pre[b + 1] - pre[a]) / (b - a + 1);
  }
  return out;
}

export function detrend(x, wSamples) {
  const m = movingAverage(x, wSamples);
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] - m[i];
  return out;
}

export function removeMean(x) {
  let s = 0;
  for (const v of x) s += v;
  s /= x.length || 1;
  return Float64Array.from(x, (v) => v - s);
}

// ---------- Biquad (RBJ cookbook), Butterworth orde 2 (Q = 1/sqrt2) ----------
export function biquad(type, fc, fs, Q = Math.SQRT1_2) {
  const w0 = (2 * Math.PI * fc) / fs, cw = Math.cos(w0), sw = Math.sin(w0);
  const alpha = sw / (2 * Q);
  let b0, b1, b2;
  if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
  else { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; } // highpass
  const a0 = 1 + alpha, a1 = -2 * cw, a2 = 1 - alpha;
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function filt1(x, c) {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  // inisialisasi keadaan dengan sampel pertama agar transien awal kecil
  x1 = x2 = x[0]; y1 = y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

function filtSections(x, secs) {
  let y = x;
  for (const c of secs) y = filt1(y, c);
  return y;
}

// Filter maju-mundur (fase nol) dengan perpanjangan ganjil di kedua ujung.
export function filtfilt(x, secs) {
  const n = x.length;
  const pad = Math.min(150, n - 1);
  const ext = new Float64Array(n + 2 * pad);
  for (let i = 0; i < pad; i++) ext[i] = 2 * x[0] - x[pad - i];
  ext.set(x, pad);
  for (let i = 0; i < pad; i++) ext[pad + n + i] = 2 * x[n - 1] - x[n - 2 - i];
  let y = filtSections(ext, secs);
  y = y.reverse();
  y = filtSections(y, secs);
  y = y.reverse();
  return y.slice(pad, pad + n);
}

export function bandpassSections(lo, hi, fs) {
  return [biquad('highpass', lo, fs), biquad('lowpass', hi, fs)];
}

// ---------- FFT radix-2 ----------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = i + k + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

// Spektrum daya: kurangi rata-rata, jendela Hann, zero-padding ke nfft.
export function spectrum(x, fs, nfft = 2048) {
  const n = x.length;
  const re = new Float64Array(nfft), im = new Float64Array(nfft);
  const m = x.reduce((a, b) => a + b, 0) / n;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1 || 1));
    re[i] = (x[i] - m) * w;
  }
  fft(re, im);
  const half = nfft / 2, freqs = new Float64Array(half), power = new Float64Array(half);
  for (let k = 0; k < half; k++) { freqs[k] = (k * fs) / nfft; power[k] = re[k] * re[k] + im[k] * im[k]; }
  return { freqs, power };
}

// ---------- Estimator laju napas ----------
export function estimateFFT(x, fs, fLo, fHi) {
  const { freqs, power } = spectrum(x, fs);
  let best = -1, bp = -1, band = 0;
  for (let k = 0; k < freqs.length; k++) {
    if (freqs[k] < fLo || freqs[k] > fHi) continue;
    band += power[k];
    if (power[k] > bp) { bp = power[k]; best = k; }
  }
  if (best < 0 || band <= 0) return { bpm: NaN, quality: 0, freqs, power };
  // interpolasi parabola di sekitar puncak untuk presisi sub-bin
  let f = freqs[best];
  if (best > 0 && best < freqs.length - 1) {
    const a = power[best - 1], b = power[best], c = power[best + 1];
    const d = a - 2 * b + c;
    if (d !== 0) f += (0.5 * (a - c)) / d * (freqs[1] - freqs[0]);
  }
  // skor kualitas: daya di sekitar puncak (+-0,04 Hz) dibanding daya seluruh band
  let near = 0;
  for (let k = 0; k < freqs.length; k++) if (Math.abs(freqs[k] - f) <= 0.04) near += power[k];
  return { bpm: f * 60, quality: near / band, freqs, power };
}

export function estimatePeaks(x, fs, fLo, fHi) {
  const n = x.length;
  const minDist = Math.max(1, Math.floor(fs / fHi));
  let s = 0;
  for (const v of x) s += v * v;
  const std = Math.sqrt(s / n);
  const thr = 0.3 * std;
  const peaks = [];
  for (let i = 1; i < n - 1; i++) {
    if (x[i] > x[i - 1] && x[i] >= x[i + 1] && x[i] > thr) {
      const last = peaks[peaks.length - 1];
      if (last !== undefined && i - last < minDist) { if (x[i] > x[last]) peaks[peaks.length - 1] = i; }
      else peaks.push(i);
    }
  }
  if (peaks.length < 2) return { bpm: NaN, quality: 0, peaks };
  const span = (peaks[peaks.length - 1] - peaks[0]) / fs;
  const bpm = ((peaks.length - 1) / span) * 60;
  // kualitas: seragamnya jarak antar-puncak (1 - koefisien variasi)
  const d = [];
  for (let i = 1; i < peaks.length; i++) d.push(peaks[i] - peaks[i - 1]);
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / d.length);
  return { bpm, quality: Math.max(0, 1 - sd / mean), peaks };
}

export function median(a) {
  if (!a.length) return NaN;
  const s = [...a].sort((p, q) => p - q), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ---------- Pipeline satu jendela ----------
// ts, ys: sampel mentah (detik, sinyal). Mengembalikan semua tahap untuk grafik dan estimasi.
export function processWindow(ts, ys, cfg) {
  const n = ts.length;
  const dur = ts[n - 1] - ts[0];
  const res = { dur, ok: false, reason: '' };
  if (n < 10 || dur < 1) { res.reason = 'data'; return res; }

  let maxGap = 0;
  for (let i = 1; i < n; i++) maxGap = Math.max(maxGap, ts[i] - ts[i - 1]);
  res.maxGap = maxGap;

  // 1) resampling
  let fs = cfg.fs, x;
  if (cfg.use.resample) x = resample(ts, ys, fs, ts[0], ts[n - 1]);
  else { x = Float64Array.from(ys); fs = (n - 1) / dur; } // anggap seragam pada fps rata-rata
  res.fs = fs;
  res.raw = removeMean(x);

  // 2) detrend
  let y = x;
  if (cfg.use.detrend) y = detrend(y, Math.round(cfg.detrendSec * fs));
  else y = removeMean(y);
  res.detr = y;

  // 3) band-pass
  if (cfg.use.bandpass) y = filtfilt(y, bandpassSections(cfg.band[0], cfg.band[1], fs));
  // 4) penghalus
  if (cfg.use.smooth && cfg.smoothN > 1) y = movingAverage(y, cfg.smoothN);
  res.filt = y;

  // deteksi gerak besar: rentang blok 3 detik terakhir vs median rentang blok
  const bl = Math.round(3 * fs);
  const ranges = [];
  for (let e = y.length; e - bl >= 0; e -= bl) {
    let lo = Infinity, hi = -Infinity;
    for (let i = e - bl; i < e; i++) { lo = Math.min(lo, res.detr[i]); hi = Math.max(hi, res.detr[i]); }
    ranges.push(hi - lo);
  }
  res.motion = ranges.length >= 4 && ranges[0] > cfg.motionRatio * median(ranges.slice(1));

  // 5) estimasi
  const est = cfg.estimator === 'peaks'
    ? estimatePeaks(y, fs, cfg.band[0], cfg.band[1])
    : estimateFFT(y, fs, cfg.band[0], cfg.band[1]);
  // spektrum selalu dihitung untuk grafik
  const sp = cfg.estimator === 'fft' ? est : estimateFFT(y, fs, cfg.band[0], cfg.band[1]);
  res.freqs = sp.freqs; res.power = sp.power;
  res.peaks = est.peaks;
  res.bpm = est.bpm; res.quality = est.quality; res.ok = true;
  return res;
}
