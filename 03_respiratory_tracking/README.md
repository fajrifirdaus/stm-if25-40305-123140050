# Tugas 3 — Respiratory Tracking dari Gerak Bahu

IF25-40305 Sistem Teknologi Multimedia · Individu · M. Fajri Firdaus (123140050)

**Aplikasi (live):** https://fajrifirdaus.github.io/stm-if25-40305-123140050/03_respiratory_tracking/

**Video demo (1-3 menit):** https://iteraacid-my.sharepoint.com/:v:/g/personal/muhammad_123140050_student_itera_ac_id/IQDkImJS-BrYSpDVV1pDQQ5iAX1ia04UG1iu6tiHoSc8Lx0?e=ok4gp7

Isi video: aplikasi berjalan, berganti metode A ke B, dan napas pelan dibanding napas cepat, dengan angka laju napas serta grafik terlihat di layar.

Aplikasi webcam yang melacak gerak vertikal bahu, mengubahnya menjadi sinyal napas, lalu menghitung laju napas (napas/menit). Seluruh pemrosesan terjadi di browser; video tidak dikirim ke server mana pun.

---

## 1. Cara pakai

Buka URL di atas, klik **Mulai kamera**, izinkan akses kamera, lalu pilih **Metode A** atau **Metode B**. Angka pertama muncul setelah 15 detik data.

**Semua cara menjalankan ada di [PETUNJUK.md](PETUNJUK.md)**, meliputi:
- menjalankan dari internet, dari laptop (Windows/macOS/Linux), dan alasan tidak boleh membuka `index.html` langsung;
- arti setiap elemen di layar dan setiap pesan status;
- cara merekam sinyal y(t) dan membuat gambar sebelum vs sesudah preprocessing;
- cara menjalankan uji otomatis di `tools/`;
- tabel gejala dan penanganan bila ada masalah.

---

## 2. Rancangan Pipeline

```
Webcam 640x480 (timestamp per frame)
  |
  +-------------------------------+-------------------------------+
  |  METODE A — klasik            |  METODE B — pose              |
  |                               |                               |
  |  resize 320x240               |  frame 640x480                |
  |  RGBA -> grayscale            |  MediaPipe Pose Landmarker    |
  |  (CLAHE opsional)             |  Lite (mode VIDEO)            |
  |  ROI bahu otomatis dari       |  tolak jika visibility < 0,5  |
  |   kotak wajah Haar:           |  y_px = rata-rata y(11),y(12) |
  |   lebar 2,6x wajah,           |  lebar = |x11 - x12|, dihaluskan |
  |   tinggi 0,9x wajah, mulai    |   dengan EMA (alpha = 0,02)   |
  |   1,1x tinggi wajah di bawah  |  y = -y_px / lebar            |
  |   atas wajah                  |                               |
  |  Shi-Tomasi maks 40 titik     |                               |
  |  Lucas-Kanade piramida        |                               |
  |   (21x21, 3 level)            |                               |
  |  buang titik menyimpang       |                               |
  |   > 3 px dari median          |                               |
  |  dy = median geser vertikal   |                               |
  |  ROI ikut bergeser            |                               |
  |  y = -(akumulasi dy) / lebar  |                               |
  |      wajah                    |                               |
  +-------------------------------+-------------------------------+
                     |
          y(t) mentah (buffer 33 detik)
                     |
   tiap 0,5 detik ambil jendela 30 detik terakhir:
   [1] Resampling linear ke 15 Hz
   [2] Detrend: kurangi rata-rata bergerak 10 detik
   [3] Band-pass 0,1-0,7 Hz (high-pass + low-pass biquad
       Butterworth orde 2, dijalankan maju-mundur / filtfilt)
   [4] Deteksi gerak besar: rentang 3 detik terakhir > 4x median
       rentang blok sebelumnya -> angka ditahan
   [5] Estimator (default: hitung puncak; alternatif: FFT)
       - hitung puncak: puncak > 0,3 std, jarak minimum fs/fHi,
         laju = (jumlah puncak - 1) / rentang waktu x 60
       - FFT: Hann + zero-padding 2048, puncak di dalam band,
         interpolasi parabola, laju = f x 60
   [6] Gerbang: data < 15 s, gerak besar, atau kualitas < 0,2
       -> angka tidak diperbarui, status ditampilkan
   [7] Median 5 estimasi terakhir, diperbarui tiap 1 detik
       -> napas/menit (satu angka desimal)
```

### Alasan tiap langkah, dan akibatnya bila dibuang

| Langkah | Alasan dipilih | Bila dibuang / dimatikan |
|---|---|---|
| Resize 320x240 (A) | Menekan beban 4x; gerak bahu tetap terlihat karena dirata-rata dari banyak titik | FPS turun, sinyal jadi lebih jarang sehingga puncak sulit ditemukan |
| Grayscale + Shi-Tomasi + LK sub-piksel (A) | Presisi sub-piksel, tanpa model deep learning; sesuai batasan "metode klasik". `calcOpticalFlowPyrLK` dan `goodFeaturesToTrack` mensyaratkan citra 1 kanal | Warna tidak menambah informasi gerak; mengirim 3 kanal tidak didukung fungsi tersebut |
| Median dy + buang outlier > 3 px (A) | Beberapa titik salah lacak tidak merusak sinyal | Satu titik yang meloncat langsung menjadi lonjakan sinyal |
| ROI dari kotak wajah (A) | Bahu tidak punya detektor klasik; wajah mudah dideteksi Haar dan bahu berada tepat di bawahnya | Fitur terambil dari latar, sinyal bukan napas |
| Deteksi ulang wajah tiap 45 frame (A) | Mengoreksi ROI yang melayang akibat akumulasi galat LK | ROI bisa melayang jauh tanpa koreksi, pelacakan menempel ke objek lain |
| Rata-rata kiri-kanan (B) | Mengurangi jitter landmark dan sebagian gerak miring badan | Noise naik, badan miring terbaca sebagai napas |
| Bagi lebar bahu (B) / lebar wajah (A) | Amplitudo tidak bergantung jarak kamera | Ambang gerak dan skor kualitas berubah tiap orang dan tiap jarak |
| EMA lebar bahu (B) | Jitter lebar tidak ikut masuk ke sinyal | Noise pada pembagi masuk ke y(t) |
| Resampling 15 Hz | FPS webcam tidak tetap, sedangkan FFT dan filter digital mengasumsikan jarak sampel tetap (lihat 4.4) | Puncak spektrum bergeser saat frame jatuh; pada uji sintetis galat sampai 0,9 napas/menit |
| Detrend 10 detik | Membuang drift lambat (badan bergeser, sandaran berubah) | Sebagian besar tertutupi band-pass; tanpa keduanya, drift kuat merusak hasil (lihat 4.5) |
| Band-pass 0,1-0,7 Hz | Menyimpan 6-42 napas/menit, membuang drift (< 0,1 Hz) dan getar (> 0,7 Hz) | Drift dan getar ikut terbaca, puncak palsu muncul; pada uji sintetis hasil bisa salah total (6,9 vs 12 napas/menit) |
| Deteksi gerak besar | Mencegah angka acak saat orang bergeser | Angka melompat saat badan bergerak |
| Hitung puncak sebagai default | Responsif, tidak butuh jendela penuh untuk melihat pola, dan sesuai data uji sendiri (lihat 4.2) | Memakai FFT sebagai default memberi hasil lebih halus tetapi kurang cocok untuk napas tak teratur |
| Gerbang kualitas < 0,2 | Angka tidak ditampilkan saat sinyal tidak jelas | Angka acak tampil saat bahu hilang atau cahaya buruk |
| Median 5 estimasi | Menstabilkan angka yang tampil | Angka bergoyang tiap detik |
| Penghalus rata-rata bergerak 3 sampel | **Dihapus dari pipeline.** Pada pengukuran, efeknya di dalam band napas hampir nol karena band-pass sudah meredam frekuensi tinggi (lihat 4.6) | Tidak ada; dipakai sebagai contoh keputusan berbasis data |


---

## 3. Parameter penting

| Parameter | Nilai default | Keterangan |
|---|---|---|
| Resolusi proses Metode A | 320x240 | dari frame webcam 640x480 |
| Laju resampling | 15 Hz | interpolasi linear |
| Jendela | 30 detik | bisa 15-40 detik di panel |
| Data minimum | 15 detik | sebelum angka pertama tampil |
| Band-pass | 0,1-0,7 Hz | setara 6-42 napas/menit |
| Detrend | rata-rata bergerak 10 detik | |
| Estimator | hitung puncak | alternatif FFT |
| Median | 5 estimasi | |
| Ambang kualitas | 0,2 | skor = daya puncak / daya band |
| Ambang gerak besar | 4x median rentang blok | blok 3 detik |
| Deteksi wajah ulang (A) | tiap 45 frame | hanya bila wajah jauh dari ROI |
| Ambang visibility bahu (B) | 0,5 | |
| Batas celah data | 2 detik | lebih dari ini, buffer direset |

Semua parameter ada di `js/config.js`. Panel di aplikasi menimpa nilai tersebut saat aplikasi mulai, sehingga angka yang dipakai kode selalu sama dengan yang terlihat di layar.

---

## 4. Hasil uji

### 4.1 Uji mandiri dengan webcam (A vs B)

Protokol: satu sesi per kondisi, hitung napas manual 1 menit sambil aplikasi berjalan, baca angka aplikasi pada detik ke-60. Jarak, cahaya, dan posisi sama antar sesi. Pengaturan default. Galat = angka aplikasi - hitungan manual.

| Kondisi | Metode | Hitung manual | Angka aplikasi | Galat (app - manual) | Galat absolut |
|---|---|---|---|---|---|
| Pelan | A (klasik) | 11 | 12 | +1 | 1 |
| Pelan | B (pose) | 19 | 23 | +4 | 4 |
| Cepat | A (klasik) | 28 | 27 | -1 | 1 |
| Cepat | B (pose) | 29 | 23 | -6 | 6 |

| Metode | MAE | Bias | Galat terburuk |
|---|---|---|---|
| A (klasik) | 1,0 | 0,0 | 1 |
| B (pose) | 5,0 | -1,0 | 6 |

Catatan penting: laju "pelan" yang benar-benar dihitung saat sesi B adalah 19 napas/menit, bukan pelan. Angka itu masuk rentang normal, jadi sesi tersebut belum benar-benar menguji napas lambat.

Pembacaan hasil:
- A lebih akurat pada data ini, dengan galat 1 napas/menit di kedua kondisi.
- Galat A hampir simetris (+1 saat pelan, -1 saat cepat), ciri perataan berlebih dari jendela 30 detik dan median 5 estimasi.
- Galat B tidak konsisten arahnya: melebihkan saat lambat, mengurangi saat cepat. Pola ini khas estimator hitung puncak: getaran kecil menambah puncak (hasil terlalu tinggi), sedangkan napas cepat yang gelombangnya menyatu menghilangkan sebagian puncak (hasil terlalu rendah).
- Sebelum uji ini, dugaan awal saya adalah B lebih unggul. Data membalik dugaan itu, dan dugaan tidak dipakai sebagai kesimpulan.

### 4.2 Perbandingan estimator: hitung puncak vs FFT

Uji sintetis, 120 percobaan per baris (napas 10-30/menit, jendela 30 detik). Angka = galat rata-rata dalam napas/menit.

| Kondisi sinyal | FFT | Hitung puncak |
|---|---|---|
| Bersih | 0,31 | 0,34 |
| Derau sedang | 0,28 | 0,31 |
| Derau berat | 0,28 | 0,44 |
| Ada harmonik (puncak ganda) | 0,32 | 4,50 |
| Napas tak teratur | 2,47 | 0,48 |

- Sinyal bersih sampai berderau: kedua estimator setara.
- Harmonik: hitung puncak gagal (menghitung puncak ganda), FFT tetap benar.
- Napas tak teratur: hitung puncak lebih baik karena menghitung siklus nyata, FFT menyebar energinya.
- Galat dasar sekitar 0,3 pada baris "bersih" berasal dari desain uji (laju target diacak ±3%), bukan dari estimator. Bandingkan antar kolom, bukan angka mutlaknya.

### 4.3 Bukti sebelum vs sesudah preprocessing

Rekaman nyata Metode A, 58,58 detik, 3516 sampel (60 sampel/detik), tanpa celah data. Gambar dibuat dengan `tools/plot_rekaman.py` dari berkas JSON hasil tombol "Rekam sinyal y(t)", memakai tahap pemrosesan yang sama dengan `js/dsp.js`. Cara menjalankannya ada di [PETUNJUK.md bagian 4](PETUNJUK.md#4-membuat-gambar-sebelum-vs-sesudah-preprocessing).

![Sebelum dan sesudah preprocessing](img/sebelum_sesudah_A.png)

- (a) y(t) mentah: gelombang napas sudah terlihat, tetapi masih ada offset dan drift (baseline menurun sepanjang rekaman).
- (b) setelah resampling 15 Hz dan detrend 10 detik: drift hilang dan sinyal terpusat di nol, sehingga puncak lebih mudah dihitung.
- (c) setelah band-pass 0,1-0,7 Hz: gelombang halus yang dipakai menghitung laju, dengan 22 puncak terdeteksi.
- (d) spektrum sebelum vs sesudah band-pass, sumbu daya skala log: menunjukkan apa yang dibuang dan apa yang dipertahankan filter. Merah = setelah detrend (sebelum band-pass), biru = sesudah band-pass, pita hijau = 0,1-0,7 Hz.

Angka dari spektrum (d) pada rekaman ini:

| Daerah | Sebelum band-pass | Sesudah band-pass | Selisih |
|---|---|---|---|
| Di bawah 0,1 Hz (drift) | -14,9 dB | -22,4 dB | ditekan 7,6 dB |
| Di dalam pita 0,1-0,7 Hz | +1,3 dB | +0,7 dB | hampir tidak berubah (0,6 dB) |
| Di atas 0,7 Hz (derau/getar) | -19,7 dB | -26,2 dB | ditekan 6,5 dB |

Puncak spektrum ada di 0,36 Hz (21,4 napas/menit), dan berada di dalam pita yang dipertahankan. Angka ini adalah puncak spektrum, bukan acuan hitungan manual, karena rekaman ini tidak punya pembanding manual.

| Tahap | Estimasi laju | Kualitas |
|---|---|---|
| Setelah band-pass, estimator hitung puncak | 22,42 napas/menit (22 puncak) | 0,92 |
| Setelah band-pass, estimator FFT | 21,42 napas/menit | 0,82 |

Selisih kedua estimator pada rekaman ini 1,0 napas/menit. Rekaman ini tidak punya hitungan manual pembanding, jadi tidak dipakai untuk menilai akurasi, hanya untuk menunjukkan pengaruh preprocessing.

### 4.4 Pengaruh resampling

Uji sintetis, sinyal 30 detik, galat dalam napas/menit.

| Kondisi frame | Pakai resampling | Tanpa resampling |
|---|---|---|
| Jarak frame rata | 0,0 | 0,0 |
| Jarak frame acak ±60% | 0,0 | 0,2 |
| 15% frame jatuh | 0,0 | 0,3-0,9 |

Resampling tidak berpengaruh bila frame datang rata, tetapi mencegah galat saat frame jatuh. Pada webcam nyata, frame jatuh cenderung mengelompok saat beban CPU naik, jadi dampaknya bisa lebih besar daripada uji ini.

### 4.5 Pengaruh detrend dan band-pass

Uji sintetis, galat dalam napas/menit.

| Kondisi drift | Detrend + band-pass | Band-pass saja | Tanpa keduanya |
|---|---|---|---|
| Drift lambat | 12,0 | 12,0 | 12,0 (kualitas 0,92) |
| Loncatan posisi | 11,9 | 11,9 | 11,9 (kualitas 0,81) |
| Drift kuat + lambat | 12,0 | 12,0 | **6,9 (salah)** |

Detrend dan band-pass saling menutupi: selama band-pass aktif, detrend hampir tidak mengubah hasil karena keduanya membuang komponen lambat. Tanpa keduanya, drift kuat membuat hasil salah total, karena daya drift menumpuk di batas bawah band dan puncak yang terpilih adalah ujung band.

### 4.6 Pengaruh penghalus rata-rata bergerak 3 sampel

Uji sintetis, 240 percobaan per baris.

| Kondisi (estimator hitung puncak) | Dengan MA 3 | Tanpa MA 3 |
|---|---|---|
| Bersih | 0,28 | 0,28 |
| Derau sedang | 0,40 (8 gagal) | 0,42 (10 gagal) |
| Derau berat | 1,11 | 1,11 |
| Getar 1,5 Hz | 0,31 | 0,31 |
| Getar 0,9 Hz | 0,47 (12 gagal) | 0,61 (22 gagal) |

Dengan estimator FFT, hasilnya identik di semua kondisi. Manfaat yang terukur hanya pada getar 0,9 Hz, sedikit di atas batas band 0,7 Hz. Karena manfaatnya kecil dan band-pass sudah bekerja, penghalus dihapus dari pipeline.

### 4.7 CLAHE (opsional, Metode A)

Uji pada tekstur sintetis: CLAHE menaikkan rentang kontras sekitar 2-2,5 kali (mis. 10 menjadi 24 pada gambar sangat redup), tetapi **tidak** mengubah jumlah titik fitur pada uji tersebut (selalu 40, batas maksimum). Uji ini tidak mengukur kestabilan pelacakan maupun ketepatan laju napas, dan tekstur sintetis lebih kaya daripada kain polos nyata. Karena itu CLAHE dibiarkan sebagai opsi yang mati secara default.

**BELUM DIUJI pada webcam nyata:** CLAHE mati vs nyala, cahaya normal vs redup.

### 4.8 Uji otomatis di repositori

| Berkas | Yang diuji | Hasil |
|---|---|---|
| `tools/test_dsp.mjs` | Pemrosesan sinyal pada sinus sintetis dengan derau, drift, dan jarak frame acak | galat terbesar di bawah 0,3 napas/menit (amatan 0,05-0,21 pada 15 kali jalan; bervariasi karena derau acak) |
| `tools/test_classic.cjs` | Metode A dengan OpenCV.js asli: gambar bertekstur digeser sinusoidal 10, 20, 30 napas/menit | galat 0,16 / 0,11 / 0,00 |

Cara menjalankan kedua uji ini ada di [PETUNJUK.md bagian 5](PETUNJUK.md#5-menjalankan-uji-otomatis).

---

## 5. Kesimpulan

1. **Metode terbaik pada data uji ini: A (klasik).** MAE 1,0 napas/menit, sedangkan B 5,0. Hasil ini hanya dari empat sesi tanpa ulangan (lihat keterbatasan).
2. **Preprocessing terbaik:** resampling 15 Hz, detrend, dan band-pass 0,1-0,7 Hz. Band-pass adalah yang paling menentukan; detrend sebagian tertutupi olehnya, tetapi tetap murah dan menurunkan transien filter.
3. **Estimator:** hitung puncak dipakai sebagai default karena lebih baik pada napas tak teratur dan tidak butuh jendela penuh. FFT lebih tahan pada gelombang dengan puncak ganda.
4. **Yang dihapus:** penghalus MA 3 (efek terukur hampir nol) dan ROI manual (disederhanakan jadi otomatis).

---

## 6. Keterbatasan

- **Satu orang, satu kamera, satu ruangan.** Kecuali dinyatakan lain, semua uji dilakukan pada penulis sendiri.
- **Satu sesi per kondisi, tanpa ulangan.** Empat sesi di 4.1 tidak cukup untuk klaim statistik; satu hasil bisa kebetulan.
- **Laju normal (12-20 napas/menit) belum diuji sebagai kondisi tersendiri.** Sesi B "pelan" sebenarnya 19 napas/menit.
- **Napas di bawah 8 napas/menit tidak andal.** Pada jendela 30 detik hanya ada sekitar 4 siklus atau kurang, dan 6 napas/menit (0,1 Hz) tepat di batas bawah band-pass.
- **Uji sintetis tidak mewakili bentuk sinyal bahu manusia.** Semua angka di 4.2, 4.4, 4.5, dan 4.6 berasal dari sinyal buatan, bukan rekaman webcam.
- **Metode A bergantung pada deteksi wajah Haar.** Wajah miring, tertutup, atau cahaya redup membuat ROI tidak terbentuk.
- **Metode A mengakumulasi dy, sehingga bisa drift.** Dikoreksi dengan deteksi wajah ulang tiap 45 frame, tetapi belum diuji pada gerakan besar.
- **Ambang kualitas 0,2 masih tebakan.** Sekitar 0,13 adalah lantai noise untuk spektrum rata, jadi 0,2 hanya sedikit di atasnya.
- **Belum ada uji ketahanan cahaya redup dan gerakan** dengan webcam nyata.

---

## 7. Bagian yang dibantu AI

Sesuai aturan tugas, AI boleh menulis kode, sedangkan rancangan pipeline harus milik mahasiswa. Berikut rincian jujurnya.

**Ditulis dengan bantuan AI (kode):**
- Seluruh berkas di `js/` (`config.js`, `dsp.js`, `trackerA.js`, `trackerB.js`, `main.js`), `index.html`, `css/style.css`, `tools/test_dsp.mjs`, `tools/test_classic.cjs`, `jalankan_lokal.bat`.
- Struktur awal rancangan pipeline diskusi dengan AI, termasuk pemilihan ROI dari wajah, Lucas-Kanade, titik 11 dan 12 MediaPipe, resampling 15 Hz, detrend, band-pass, FFT, dan median 5 estimasi.
- Skrip uji sintetis dan skrip verifikasi yang dipakai selama pengembangan.

**Keputusan dan pekerjaan penulis:**
- Menjalankan uji dengan webcam sendiri dan mencatat hasilnya (tabel 4.1).
- Menetapkan Metode A sebagai metode terbaik berdasaarkan uji mandiri. 
- Memilih hitung puncak sebagai estimator default berdasarkan hasil uji.
- Memutuskan menghapus penghalus rata-rata bergerak 3 sampel setelah melihat bahwa efeknya kecil.
- Memutuskan menghapus ROI manual agar alur pemakaian sederhana.
- Meminta angka laju napas ditampilkan satu desimal agar galat terhadap hitungan manual terlihat.
- Menyusun dan memutuskan isi README ini, termasuk tabel dan kesimpulan.
- menetapkan nilai parameter config

---

## 8. Struktur berkas

```
03_respiratory_tracking/
├── README.md
├── PETUNJUK.md                # cara menjalankan, memakai, dan mencari masalah
├── index.html
├── jalankan_lokal.bat        # server lokal untuk uji di laptop
├── css/style.css
├── js/
│   ├── config.js             # semua parameter
│   ├── dsp.js                # resampling, detrend, band-pass, FFT, estimator
│   ├── trackerA.js           # Metode A: Haar + Shi-Tomasi + Lucas-Kanade
│   ├── trackerB.js           # Metode B: MediaPipe Pose titik 11 & 12
│   └── main.js               # kamera, loop, tampilan, panel pengaturan, rekam
├── assets/
│   ├── opencv.js
│   ├── haarcascade_frontalface_default.xml
│   ├── pose_landmarker_lite.task
│   └── mediapipe/            # vision_bundle + wasm
├── tools/
│   ├── test_dsp.mjs
│   └── test_classic.cjs
└── img/                      # grafik sebelum/sesudah dan tangkapan layar
```

---

## 9. Privasi

Video dan frame tidak disimpan dan tidak dikirim ke server. Pemrosesan seluruhnya di browser. Tombol "Rekam sinyal y(t)" hanya menyimpan angka sinyal dan waktu ke berkas JSON di komputer pengguna, tanpa gambar.

---
