"""Visualisasi rekaman sinyal y(t) dari tombol "Rekam sinyal y(t)".

Menjalankan tahap preprocessing yang sama dengan pipeline di js/dsp.js:
resampling -> detrend -> band-pass (biquad orde 2, filtfilt) -> estimator.

Contoh:
    .venv/Scripts/python.exe tools/plot_rekaman.py rekaman.json img/sebelum_sesudah.png
"""

import argparse
import json
import os
import sys

import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


# ---------- fungsi yang meniru js/dsp.js ----------
def resample(t, y, fs):
    t0, t1 = t[0], t[-1]
    n = int(np.floor((t1 - t0) * fs)) + 1
    tr = t0 + np.arange(n) / fs
    return tr, np.interp(tr, t, y)


def moving_average(x, w):
    w = max(1, int(round(w)))
    half = max(1, w // 2)
    out = np.empty_like(x)
    n = len(x)
    for i in range(n):
        a, b = max(0, i - half), min(n - 1, i + half)
        out[i] = x[a:b + 1].mean()
    return out


def detrend(x, w_samples):
    return x - moving_average(x, w_samples)


def biquad(kind, fc, fs, q=1 / np.sqrt(2)):
    w0 = 2 * np.pi * fc / fs
    cw, sw = np.cos(w0), np.sin(w0)
    alpha = sw / (2 * q)
    if kind == "lowpass":
        b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2]
    else:
        b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]
    a0 = 1 + alpha
    return [v / a0 for v in b], [-2 * cw / a0, (1 - alpha) / a0]


def lfilter(x, b, a):
    y = np.empty_like(x)
    x1 = x2 = x[0]
    y1 = y2 = 0.0
    for i, xi in enumerate(x):
        v = b[0] * xi + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2
        x2, x1 = x1, xi
        y2, y1 = y1, v
        y[i] = v
    return y


def filtfilt(x, sections):
    # Sama dengan js/dsp.js: perpanjangan ganjil (mirror) sepanjang pad di kedua ujung.
    n = len(x)
    pad = min(150, n - 1)
    left = 2 * x[0] - x[pad:0:-1]          # x[pad], x[pad-1], ..., x[1]
    right = 2 * x[-1] - x[-2:-pad - 2:-1]  # x[n-2], x[n-3], ..., x[n-pad-1]
    y = np.concatenate([left, x, right])
    for b, a in sections:
        y = lfilter(y, b, a)
    y = y[::-1]
    for b, a in sections:
        y = lfilter(y, b, a)
    y = y[::-1]
    return y[pad:pad + n]


def bandpass(x, lo, hi, fs):
    return filtfilt(x, [biquad("highpass", lo, fs), biquad("lowpass", hi, fs)])


def spectrum(x, fs, nfft=2048):
    # Sama dengan js/dsp.js: jendela Hann periodik (2*pi*i/n) atas n sampel asli,
    # lalu zero-padding sampai nfft. Tidak ada koreksi skala karena hanya puncak yang dipakai.
    n = len(x)
    w = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / (n - 1 if n > 1 else 1))
    xw = (x - x.mean()) * w
    spec = np.abs(np.fft.rfft(xw, nfft)) ** 2
    f = np.fft.rfftfreq(nfft, 1 / fs)
    return f, spec


def estimate_fft(x, fs, lo, hi):
    f, p = spectrum(x, fs)
    band = (f >= lo) & (f <= hi)
    if not band.any() or p[band].sum() <= 0:
        return float("nan"), 0.0
    k = int(np.argmax(np.where(band, p, -np.inf)))
    fpk = f[k]
    if 0 < k < len(f) - 1:  # interpolasi parabola, sama dengan js/dsp.js
        den = p[k - 1] - 2 * p[k] + p[k + 1]
        if den != 0:
            fpk += 0.5 * (p[k - 1] - p[k + 1]) / den * (f[1] - f[0])
    near = np.abs(f - fpk) <= 0.04
    return fpk * 60, p[near].sum() / p[band].sum()


def estimate_peaks(x, fs, lo, hi):
    dist = max(1, int(fs / hi))
    thr = 0.3 * np.std(x)
    peaks = []
    for i in range(1, len(x) - 1):
        if x[i] > x[i - 1] and x[i] >= x[i + 1] and x[i] > thr:
            if peaks and i - peaks[-1] < dist:
                if x[i] > x[peaks[-1]]:
                    peaks[-1] = i
            else:
                peaks.append(i)
    if len(peaks) < 2:
        return float("nan"), 0.0, peaks
    span = (peaks[-1] - peaks[0]) / fs
    bpm = (len(peaks) - 1) / span * 60
    d = np.diff(peaks)
    quality = max(0.0, 1 - d.std() / d.mean()) if d.mean() else 0.0
    return bpm, quality, peaks


# ---------- gambar ----------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("json_path")
    ap.add_argument("out_path")
    ap.add_argument("--fs", type=float, default=None, help="override laju resampling")
    args = ap.parse_args()

    data = json.load(open(args.json_path, encoding="utf-8"))
    samples = np.array(data["samples"], dtype=float)
    t, y = samples[:, 0], samples[:, 1]
    cfg = data.get("cfg", {})
    fs = args.fs or cfg.get("fs", 15)
    lo, hi = cfg.get("band", [0.1, 0.7])
    detrend_sec = cfg.get("detrendSec", 10)
    dur = t[-1] - t[0]

    tr, yr = resample(t, y, fs)
    yd = detrend(yr - yr.mean(), detrend_sec * fs)
    yb = bandpass(yd, lo, hi, fs)
    bpm_fft, q_fft = estimate_fft(yb, fs, lo, hi)
    bpm_pk, q_pk, peaks = estimate_peaks(yb, fs, lo, hi)
    f, p_pre = spectrum(yd, fs)   # setelah detrend, sebelum band-pass
    _, p_post = spectrum(yb, fs)  # setelah band-pass
    band = (f >= lo) & (f <= hi)
    f_peak = bpm_fft / 60

    fig, ax = plt.subplots(4, 1, figsize=(11, 10.5))
    fig.suptitle(
        f"Rekaman Metode {data.get('method', '?')} — durasi {dur:.1f} s, {len(t)} sampel, "
        f"{len(t) / dur:.1f} sampel/detik",
        fontsize=12, fontweight="bold")

    ax[0].plot(t, y, color="#555", lw=1.2)
    ax[0].set_title("(a) Sinyal mentah y(t) sebelum preprocessing (masih ada offset dan drift)")
    ax[0].set_ylabel("y (satuan ternormalisasi)")

    ax[1].plot(tr, yd, color="#1f77b4", lw=1.4)
    ax[1].set_title(f"(b) Setelah resampling {fs:g} Hz + detrend (rata-rata bergerak {detrend_sec:g} s)")
    ax[1].set_ylabel("y")

    ax[2].plot(tr, yb, color="#2ca02c", lw=1.8)
    if len(peaks):
        ax[2].plot(tr[peaks], yb[peaks], "o", color="#f0b429", ms=5, label=f"puncak terdeteksi ({len(peaks)})")
        ax[2].legend(loc="upper right", fontsize=9)
    ax[2].set_title(f"(c) Setelah band-pass {lo:g}-{hi:g} Hz — sinyal yang dipakai menghitung laju")
    ax[2].set_ylabel("y")
    ax[2].set_xlabel("waktu (detik)")

    floor = max(p_post.max(), p_pre.max()) * 1e-10   # batas bawah agar tidak log(0)
    ax[3].axvspan(lo, hi, color="#2ca02c", alpha=0.12, label=f"pita band-pass {lo:g}-{hi:g} Hz")
    ax[3].semilogy(f, np.maximum(p_pre, floor), color="#d62728", lw=1.2, label="sebelum (setelah detrend)")
    ax[3].semilogy(f, np.maximum(p_post, floor), color="#1f77b4", lw=1.4, label="sesudah (band-pass)")
    ax[3].axvline(f_peak, color="#2ca02c", ls="--", lw=1.2,
                  label=f"puncak FFT {bpm_fft:.1f} napas/menit ({f_peak:.2f} Hz)")
    ax[3].set_xlim(0, 2.0)
    ax[3].set_ylim(floor, max(p_pre.max(), p_post.max()) * 3)
    ax[3].set_title("(d) Spektrum: apa yang dibuang dan apa yang dipertahankan")
    ax[3].set_xlabel("frekuensi (Hz)")
    ax[3].set_ylabel("daya (skala log)")
    ax[3].legend(loc="upper right", fontsize=8.5)
    ax[3].grid(True, which="major", alpha=0.25)

    fig.tight_layout()
    os.makedirs(os.path.dirname(os.path.abspath(args.out_path)), exist_ok=True)
    fig.savefig(args.out_path, dpi=130)
    plt.close(fig)

    print(f"gambar  : {args.out_path}")
    print(f"durasi  : {dur:.2f} s, {len(t)} sampel, {len(t)/dur:.1f} sampel/detik")
    print(f"rentang y mentah: {y.min():.6f} .. {y.max():.6f} (span {y.max()-y.min():.6f})")
    print(f"estimasi FFT   : {bpm_fft:.2f} napas/menit (kualitas {q_fft:.2f})")
    print(f"estimasi puncak: {bpm_pk:.2f} napas/menit (kualitas {q_pk:.2f}, {len(peaks)} puncak)")
    if dur < 15:
        print(f"PERINGATAN: rekaman hanya {dur:.1f} s, jauh di bawah jendela minimum "
              f"{cfg.get('minSec', 15)} s. Angka laju di atas tidak sah.")


if __name__ == "__main__":
    sys.exit(main())
