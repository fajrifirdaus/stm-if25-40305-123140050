// Metode A: klasik, tanpa model pose/deep learning.
// ROI bahu otomatis dari kotak wajah (Haar cascade) digeser ke bawah.
// Fitur Shi-Tomasi di dalam ROI dilacak dengan Lucas-Kanade (piramida). dy = median pergeseran vertikal.
// Sinyal y(t) = akumulasi dy (naik = positif), dibagi lebar wajah sebagai skala.

export function loadOpenCV(src = 'assets/opencv.js') {
  return new Promise((resolve, reject) => {
    if (window.cv && window.cv.Mat) return resolve(window.cv);
    const s = document.createElement('script');
    s.src = src;
    s.onerror = () => reject(new Error('Gagal memuat OpenCV.js'));
    // Objek cv hasil build Emscripten punya method `then`. Jika di-resolve apa adanya,
    // Promise memanggil `then` berulang tanpa henti dan thread macet. Hapus dulu.
    const finish = (c) => { try { delete c.then; } catch (e) { c.then = undefined; } resolve(c); };
    s.onload = () => {
      const c = window.cv;
      if (c && c.Mat) finish(c);
      else c.onRuntimeInitialized = () => finish(window.cv);
    };
    document.head.appendChild(s);
  });
}

export class ClassicTracker {
  constructor(cv, W = 320, H = 240) {
    this.cv = cv; this.W = W; this.H = H;
    this.rgba = new cv.Mat(H, W, cv.CV_8UC4);
    this.gray = new cv.Mat();
    this.eq = new cv.Mat();
    this.prev = new cv.Mat();
    this.clahe = null;
    this.face = null;
    this.cascade = null;
    this.reset();
  }

  async init(cascadeUrl = 'assets/haarcascade_frontalface_default.xml') {
    const cv = this.cv;
    const data = new Uint8Array(await (await fetch(cascadeUrl)).arrayBuffer());
    cv.FS_createDataFile('/', 'face.xml', data, true, false, false);
    this.cascade = new cv.CascadeClassifier();
    if (!this.cascade.load('face.xml')) throw new Error('Gagal memuat Haar cascade');
  }

  reset() {
    this.roi = null;        // {x,y,w,h} di koordinat tracker (W x H)
    this.scale = 1;
    this.pts = [];
    this.acc = 0;
    this.hasPrev = false;
    this.framesSinceSeed = 0;
    this.frameCount = 0;
    this.faceBox = null;
  }

  clip(r) {
    const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y));
    const w = Math.min(this.W - x, Math.round(r.w)), h = Math.min(this.H - y, Math.round(r.h));
    return { x, y, w, h };
  }

  detectFace() {
    const cv = this.cv;
    const faces = new cv.RectVector();
    this.cascade.detectMultiScale(this.gray, faces, 1.1, 4, 0, new cv.Size(32, 32), new cv.Size(0, 0));
    let best = null;
    for (let i = 0; i < faces.size(); i++) {
      const f = faces.get(i);
      if (!best || f.width * f.height > best.w * best.h) best = { x: f.x, y: f.y, w: f.width, h: f.height };
    }
    faces.delete();
    return best;
  }

  // ROI bahu = lebar 2,6x wajah, dari 1,1x sampai 2,0x tinggi wajah di bawah atas wajah
  roiFromFace(f) {
    const cx = f.x + f.w / 2;
    return this.clip({ x: cx - 1.3 * f.w, y: f.y + 1.1 * f.h, w: 2.6 * f.w, h: 0.9 * f.h });
  }

  seed(img) {
    const cv = this.cv, r = this.roi;
    const mask = cv.Mat.zeros(this.H, this.W, cv.CV_8UC1);
    cv.rectangle(mask, new cv.Point(r.x, r.y), new cv.Point(r.x + r.w - 1, r.y + r.h - 1), new cv.Scalar(255), -1);
    const corners = new cv.Mat();
    cv.goodFeaturesToTrack(img, corners, 40, 0.01, 5, mask, 5, false, 0.04);
    const pts = [];
    for (let i = 0; i < corners.rows; i++) pts.push({ x: corners.data32F[i * 2], y: corners.data32F[i * 2 + 1] });
    mask.delete(); corners.delete();
    this.pts = pts; this.framesSinceSeed = 0;
  }

  // ctx: konteks canvas W x H berisi frame terbaru (tidak dicerminkan). cfg: DEFAULTS.
  step(ctx, cfg) {
    const cv = this.cv;
    this.rgba.data.set(ctx.getImageData(0, 0, this.W, this.H).data);
    cv.cvtColor(this.rgba, this.gray, cv.COLOR_RGBA2GRAY);
    let cur = this.gray;
    if (cfg.useCLAHE) {
      if (!this.clahe) this.clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
      this.clahe.apply(this.gray, this.eq);
      cur = this.eq;
    }

    // Deteksi wajah: saat ROI belum ada, saat fitur hilang, atau berkala (tiap 45 frame)
    // untuk mengoreksi ROI yang melayang. Dilewati bila cascade belum dimuat (mis. uji tanpa wajah).
    this.frameCount++;
    if (this.cascade && (!this.roi || this.pts.length < 8 || this.frameCount % 45 === 0)) {
      const f = this.detectFace();
      if (f) {
        const nr = this.roiFromFace(f);
        const cx = nr.x + nr.w / 2, cy = nr.y + nr.h / 2;
        const far = !this.roi
          || Math.abs(cx - (this.roi.x + this.roi.w / 2)) > 0.5 * f.w
          || Math.abs(cy - (this.roi.y + this.roi.h / 2)) > 0.5 * f.h;
        this.faceBox = f;
        if (far) {
          if (!this.roi) this.scale = f.w; // normalisasi amplitudo: lebar wajah saat ROI pertama
          this.roi = nr; this.pts = []; this.framesSinceSeed = 0;
        }
      }
    }
    if (!this.roi) { this.copyPrev(cur); this.hasPrev = false; return { ok: false, reason: 'wajah' }; }

    if (this.pts.length < 8 || this.framesSinceSeed > 90 || !this.hasPrev) {
      if (this.pts.length < 8 || this.framesSinceSeed > 90) this.seed(cur);
    }
    this.framesSinceSeed++;

    let out = { ok: false, reason: this.hasPrev && this.pts.length >= 8 ? 'fitur' : 'init', roi: this.roi, pts: this.pts, face: this.faceBox };
    if (this.hasPrev && this.pts.length >= 8) {
      const n = this.pts.length;
      const p0 = cv.matFromArray(n, 1, cv.CV_32FC2, this.pts.flatMap((p) => [p.x, p.y]));
      const p1 = new cv.Mat(), st = new cv.Mat(), err = new cv.Mat();
      cv.calcOpticalFlowPyrLK(this.prev, cur, p0, p1, st, err, new cv.Size(21, 21), 3,
        new cv.TermCriteria(cv.TermCriteria_EPS | cv.TermCriteria_COUNT, 20, 0.03));
      const good = [], dys = [], dxs = [];
      for (let i = 0; i < n; i++) {
        if (!st.data[i]) continue;
        const nx = p1.data32F[i * 2], ny = p1.data32F[i * 2 + 1];
        if (nx < 0 || ny < 0 || nx >= this.W || ny >= this.H) continue;
        good.push({ x: nx, y: ny });
        dxs.push(nx - this.pts[i].x); dys.push(ny - this.pts[i].y);
      }
      p0.delete(); p1.delete(); st.delete(); err.delete();
      if (good.length >= 6) {
        const med = (a) => { const s = [...a].sort((u, v) => u - v), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
        const mdx = med(dxs), mdy = med(dys);
        // buang titik yang menyimpang jauh dari median (salah lacak)
        const keep = good.filter((_, i) => Math.abs(dys[i] - mdy) < 3 && Math.abs(dxs[i] - mdx) < 3);
        this.acc += -mdy;
        this.roi = this.clip({ x: this.roi.x + mdx, y: this.roi.y + mdy, w: this.roi.w, h: this.roi.h });
        this.pts = keep;
        out = { ok: true, y: this.acc / this.scale, roi: this.roi, pts: this.pts, face: this.faceBox };
      } else {
        this.pts = []; // paksa seed ulang di frame berikutnya
      }
    }
    this.copyPrev(cur); this.hasPrev = true;
    return out;
  }

  copyPrev(cur) { cur.copyTo(this.prev); }
}
