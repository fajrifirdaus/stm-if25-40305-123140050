# Petunjuk Menjalankan

Semua perintah di bawah dijalankan dari folder `03_respiratory_tracking`.

```
cd "03_respiratory_tracking"
```

---

## 1. Menjalankan aplikasi

### 1a. Langsung dari internet (paling mudah)

Buka: https://fajrifirdaus.github.io/stm-if25-40305-123140050/03_respiratory_tracking/

Tidak perlu memasang apa pun. Halaman sudah HTTPS, jadi browser mengizinkan akses kamera.

### 1b. Di laptop sendiri (Windows)

1. Klik dua kali `jalankan_lokal.bat`.
2. Skrip mencari Python (`python` atau `py`), memilih port bebas mulai dari 8123, membuka browser, lalu menjalankan server.
3. Alamat muncul di jendela hitam, misalnya `http://localhost:8123/`.
4. Untuk menghentikan server: tutup jendela hitam itu, atau tekan `Ctrl+C`.

Kalau muncul "Python tidak ditemukan", pasang Python dari https://www.python.org/downloads/ lalu ulangi.

### 1c. Di laptop sendiri (macOS / Linux)

```bash
python3 -m http.server 8123 --bind 127.0.0.1
```

Lalu buka `http://localhost:8123/`.

### Mengapa tidak boleh membuka `index.html` langsung?

Berkas itu harus dibuka lewat `http://`, bukan `file://`. Alasannya: aplikasi memakai modul ES dan memuat model MediaPipe serta OpenCV.js. Pada `file://` browser memblokir keduanya, dan kamera juga hanya diizinkan di `localhost` atau HTTPS.

---

## 2. Memakai aplikasi

1. Klik **Mulai kamera**, lalu izinkan akses kamera.
2. Duduk tegak 60-100 cm dari kamera. Kepala dan **kedua bahu** harus terlihat penuh.
3. Cahaya cukup dan merata, baju kontras dengan latar, badan diam.
4. Pilih **Metode A** (klasik) atau **Metode B** (pose). Sinyal otomatis direset saat berganti metode.
5. Angka pertama muncul setelah 15 detik data, lalu membaik sampai jendela 30 detik penuh.
6. Buka **Pengaturan pemrosesan sinyal** bila perlu mengubah band, jendela, atau estimator.

Arti elemen di layar:

| Elemen | Arti |
|---|---|
| Kotak biru | ROI bahu Metode A, ditentukan otomatis dari wajah |
| Kotak abu-abu | Kotak wajah hasil deteksi Haar |
| Titik kuning | Fitur yang dilacak Lucas-Kanade (Metode A) |
| Titik hijau dan garis | Landmark bahu 11 dan 12 (Metode B) |
| Grafik "Sinyal napas" | Garis abu-abu: setelah detrend. Garis hijau: setelah band-pass |
| Grafik "Spektrum" | Spektrum sinyal hasil preprocessing; garis putus-putus = batas band-pass |
| Kualitas | Kemurnian sinyal 0-1. Di bawah 0,2 angka tidak diperbarui |
| FPS | Laju frame kamera yang benar-benar didapat |
| Data | Panjang data dalam jendela (maksimum 30 detik) |

Pesan status yang mungkin muncul: "Mengumpulkan data...", "Menyiapkan pelacakan...", "Sinyal lemah. Angka belum diperbarui.", "Gerakan besar terdeteksi", "Wajah tidak ditemukan", "Tubuh tidak terdeteksi".

---

## 3. Merekam sinyal untuk eksperimen

1. Buka **Pengaturan pemrosesan sinyal**.
2. Klik **Rekam sinyal y(t)**, lalu bernapas seperti biasa.
3. Klik **Berhenti & unduh**. Berkas `rekaman_A_<angka>.json` terunduh.
4. Rekaman hanya berisi angka: `method`, `cfg` (pengaturan saat merekam), dan `samples` berupa pasangan `[waktu, y(t)]`. Tidak ada video atau gambar.

Rekaman ini berisi sinyal **mentah**. Tahap detrend dan band-pass tidak disimpan karena bisa dihitung ulang dari mentah, dan itu yang dilakukan skrip di bagian 4.

---

## 4. Membuat gambar sebelum vs sesudah preprocessing

Butuh Python dengan `matplotlib` dan `numpy`. Proyek ini sudah punya `.venv` di folder induk repo.

Windows:

```bash
..\.venv\Scripts\python.exe tools\plot_rekaman.py "C:\path\rekaman_A_123.json" img\sebelum_sesudah_A.png
```

macOS / Linux:

```bash
../.venv/bin/python tools/plot_rekaman.py ~/rekaman_A_123.json img/sebelum_sesudah_A.png
```

Tanpa `.venv`, pasang dulu:

```bash
python -m pip install matplotlib numpy
```

Gambar berisi empat panel: (a) sinyal mentah, (b) setelah resampling dan detrend, (c) setelah band-pass beserta puncak yang terdeteksi, (d) spektrum sinyal (c). Skrip juga mencetak estimasi laju untuk kedua estimator, dan memperingatkan bila durasi rekaman kurang dari 15 detik.

Catatan: spektrum dihitung dari sinyal yang **sudah** difilter, jadi pita di luar 0,1-0,7 Hz tampak hampir nol. Itu wajar.

---

## 5. Menjalankan uji otomatis

Butuh Node.js.

```bash
node tools/test_dsp.mjs       # pemrosesan sinyal pada sinyal sintetis
node tools/test_classic.cjs   # Metode A dengan OpenCV.js asli, 1-3 menit
```

`tools/test_dsp.mjs` mencetak laju terdeteksi untuk 8-35 napas/menit dengan estimator FFT dan hitung puncak. `tools/test_classic.cjs` menggeser gambar bertekstur secara sinusoidal dan memeriksa galat hasil.

Catatan: `js/package.json` berisi `{"type":"module"}` dan harus tetap ada agar Node membaca modul ES. Jangan dihapus.

---

## 6. Mencari masalah

| Gejala | Penyebab dan penanganan |
|---|---|
| Halaman kosong atau CSS tidak termuat | Dibuka lewat `file://`. Jalankan server lokal (bagian 1b atau 1c) |
| Kamera tidak menyala | Bukan HTTPS dan bukan `localhost`, atau izin kamera ditolak di pengaturan situs |
| "Memuat model pose..." lama sekali | Model 5,8 MB dan WASM 9 MB harus terunduh. Setelah sekali, browser menyimpannya di cache |
| Metode A: "Wajah tidak ditemukan" | Hadap kamera, cukup cahaya, wajah tidak tertutup. Haar cascade gagal pada wajah miring atau gelap |
| Metode A: "Titik fitur di ROI kurang" | ROI jatuh di baju polos. Pakai baju bertekstur, atau nyalakan CLAHE |
| Angka tidak muncul setelah 30 detik | Cek kolom Kualitas dan pesan status; biasanya sinyal lemah atau gerakan besar |
| Grafik tidak menampilkan titik puncak | Pastikan estimator di panel adalah "Hitung puncak", bukan FFT |
| Angka berbeda antara tampilan panel dan perilaku | Muat ulang dengan `Ctrl+Shift+R` agar `config.js` tidak dari cache lama |
| Port 8123 sudah dipakai | `jalankan_lokal.bat` otomatis memakai port berikutnya (8124, 8125, ...) |

---

## 7. Setelah mengubah kode

Situs GitHub Pages memuat berkas langsung dari cabang `main`, tanpa build. Setelah `git push`, tunggu sekitar 1 menit, lalu muat ulang dengan `Ctrl+Shift+R`. Tidak ada langkah build atau kompilasi.
