// Semua parameter pemrosesan sinyal dikumpulkan di sini supaya mudah dituning dan dicatat di README.
export const DEFAULTS = {
  fs: 15, // Hz, laju resampling seragam
  winSec: 30, // detik, panjang jendela geser
  minSec: 15, // detik, data minimum sebelum angka ditampilkan
  updateSec: 1.0, // detik, interval pembaruan estimasi
  detrendSec: 10, // detik, panjang moving average untuk detrend
  band: [0.1, 0.7], // Hz, band-pass
  smoothN: 3, // sampel, moving average penghalus
  use: { resample: true, detrend: true, bandpass: true, smooth: true },
  estimator: 'fft', // 'fft' | 'peaks'
  medianN: 5, // median atas N estimasi terakhir
  motionRatio: 4, // blok 3 detik terakhir dianggap gerak besar jika rentangnya > ratio x median blok
  minQuality: 0.2, // skor kualitas spektrum minimum agar angka diperbarui
  maxGapSec: 2, // celah data terbesar yang masih ditoleransi
  useCLAHE: false, // hanya Metode A
};
