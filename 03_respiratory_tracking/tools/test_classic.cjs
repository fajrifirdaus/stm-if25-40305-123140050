// Uji Metode A di Node: node tools/test_classic.cjs
// Gambar bertekstur digeser vertikal sinusoidal (amplitudo 1.5 px) pada napas yang diketahui.
const path = require('path');
const cvmod = require(path.join(__dirname, '../assets/opencv.js'));
(async () => {
  const cv = cvmod.Mat ? cvmod : await new Promise(r => { cvmod.onRuntimeInitialized = () => { delete cvmod.then; r(cvmod); }; });
  const { ClassicTracker } = await import('../js/trackerA.js');
  const { processWindow } = await import('../js/dsp.js');
  const { DEFAULTS } = await import('../js/config.js');
  const W = 320, H = 240;
  // tekstur acak halus
  const tex = new cv.Mat(H + 20, W, cv.CV_8UC1);
  for (let i = 0; i < tex.data.length; i++) tex.data[i] = (Math.random() * 255) | 0;
  cv.GaussianBlur(tex, tex, new cv.Size(5, 5), 0);
  for (const bpm of [10, 20, 30]) {
    const c = new ClassicTracker(cv, W, H);
    c.roi = c.clip({ x: 60, y: 130, w: 200, h: 80 }); c.scale = 100; // gambar uji tanpa wajah: ROI disetel langsung
    const ts = [], ys = []; let t = 0;
    const fs = 25;
    while (t < 32) {
      const dy = 1.5 * Math.sin(2 * Math.PI * (bpm / 60) * t) + 0.01 * t; // + drift
      const M = cv.matFromArray(2, 3, cv.CV_64FC1, [1, 0, 0, 0, 1, dy]);
      const fr = new cv.Mat(); cv.warpAffine(tex, fr, M, new cv.Size(W, H), cv.INTER_LINEAR, cv.BORDER_REFLECT);
      const rgba = new cv.Mat(); cv.cvtColor(fr, rgba, cv.COLOR_GRAY2RGBA);
      for (let i = 0; i < rgba.data.length; i += 4) { const nz = ((Math.random() + Math.random() + Math.random() - 1.5) * 4) | 0; rgba.data[i] = Math.max(0, Math.min(255, rgba.data[i] + nz)); rgba.data[i+1] = rgba.data[i]; rgba.data[i+2] = rgba.data[i]; }
      const ctx = { getImageData: () => ({ data: rgba.data }) };
      const r = c.step(ctx, { ...DEFAULTS, useCLAHE: false });
      if (r.ok) { ts.push(t); ys.push(r.y); }
      M.delete(); fr.delete(); rgba.delete();
      t += 1 / fs;
    }
    const out = processWindow(ts.slice(-Math.round(30 * fs)), ys.slice(-Math.round(30 * fs)), DEFAULTS);
    console.log(`true ${bpm} bpm -> est ${out.bpm.toFixed(2)} (q=${out.quality.toFixed(2)}), frames ok ${ts.length}`);
  }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
