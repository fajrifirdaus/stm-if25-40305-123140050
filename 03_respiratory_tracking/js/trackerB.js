// Metode B: MediaPipe Pose Landmarker (lite), titik bahu kiri (11) dan kanan (12).
// Sinyal y(t) = -(rata-rata y kedua bahu, piksel) / lebar bahu yang dihaluskan (EMA lambat).
// Lebar bahu dihaluskan agar jitter lebar tidak ikut menjadi sinyal (lihat README).
import { FilesetResolver, PoseLandmarker } from '../assets/mediapipe/vision_bundle.mjs';

export class PoseTracker {
  constructor() { this.lm = null; this.lastTs = 0; this.wEma = null; }

  async init() {
    const fileset = await FilesetResolver.forVisionTasks('assets/mediapipe');
    this.lm = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: 'assets/pose_landmarker_lite.task', delegate: 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }

  reset() { this.wEma = null; }

  // video: elemen <video>. Mengembalikan {ok, y, pts, reason}.
  step(video, tNow) {
    const W = video.videoWidth, H = video.videoHeight;
    let ts = Math.floor(tNow * 1000);
    if (ts <= this.lastTs) ts = this.lastTs + 1; // MediaPipe butuh timestamp naik ketat
    this.lastTs = ts;
    const res = this.lm.detectForVideo(video, ts);
    const L = res.landmarks && res.landmarks[0];
    if (!L) return { ok: false, reason: 'pose' };
    const a = L[11], b = L[12];
    const vis = Math.min(a.visibility ?? 1, b.visibility ?? 1);
    if (vis < 0.5 || a.y < 0 || a.y > 1 || b.y < 0 || b.y > 1) return { ok: false, reason: 'bahu' };
    const wPx = Math.abs(a.x - b.x) * W;
    if (wPx < 20) return { ok: false, reason: 'bahu' };
    this.wEma = this.wEma === null ? wPx : this.wEma + 0.02 * (wPx - this.wEma);
    const yPx = ((a.y + b.y) / 2) * H;
    return {
      ok: true,
      y: -yPx / this.wEma,
      pts: [{ x: a.x * W, y: a.y * H }, { x: b.x * W, y: b.y * H }],
    };
  }
}
