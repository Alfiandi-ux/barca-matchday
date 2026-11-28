# FCB Matchday — Tracker FC Barcelona

Aplikasi web penggemar untuk memantau **FC Barcelona musim 2026/27**: hitung mundur laga berikutnya, jadwal, hasil, klasemen LaLiga, dan berita terbaru dari situs resmi klub.

Dibuat dengan HTML, CSS, dan JavaScript murni — tanpa build tool, tanpa framework, dan bisa dibuka langsung di browser HP maupun desktop.

[![Download APK](https://img.shields.io/badge/Download%20APK-FCB%20Matchday-004D98?style=for-the-badge&logo=android&logoColor=white)](https://github.com/Alfiandi-ux/barca-matchday/releases/latest/download/FCB-Matchday.apk)
[![GitHub Release](https://img.shields.io/github/v/release/Alfiandi-ux/barca-matchday?style=for-the-badge&color=A50044&label=Release)](https://github.com/Alfiandi-ux/barca-matchday/releases)

> **Tidak resmi.** Proyek ini bukan afiliasi FC Barcelona. Data dan gambar berasal dari [fcbarcelona.com](https://www.fcbarcelona.com).

---

## Fitur

- **Matchday** — kartu laga berikutnya lengkap dengan hitung mundur, waktu WIB, venue, form 5 laga terakhir, dan profil lawan.
- **Jadwal** — seluruh 29 laga tersisa, filter kompetisi (LaLiga/Champions/Lainnya) dan kandang/tandang, dikelompokkan per bulan.
- **Pengingat lokal** — tandai laga favorit; tersimpan di `localStorage` perangkat.
- **Ekspor kalender** — unduh file `.ics` per laga untuk Google Calendar/Apple Calendar.
- **Hasil** — 23 laga terakhir dengan skor, badge W/D/L, dan filter kompetisi.
- **Klasemen** — tabel LaLiga 20 tim, highlight Barça, zona Champions/Europa/degradasi, dan form 5 laga.
- **Skuad & statistik** — 26 pemain dengan gol, assist, menit bermain, rating, kartu, dan statistik khusus per posisi. Dilengkapi papan top skor/top assist, filter posisi, pengurutan, serta kartu detail pemain.
- **Berita** — 15 berita terbaru (tim utama + klub) dengan ringkasan Bahasa Indonesia, filter kategori, dan pencarian.
- **PWA** — bisa dipasang ke home screen dan menyimpan aset inti untuk akses offline setelah kunjungan pertama.
- **Responsif** — layout desktop, tablet, dan HP; bottom navigation khusus mobile.
- **Aksesibilitas** — navigasi keyboard, `aria-*`, focus ring, dan dukungan `prefers-reduced-motion`.

---

## Cara menjalankan

### Termux / Linux / macOS

```bash
cd ~/barca-matchday
bash serve.sh
```

Lalu buka `http://localhost:8080` di browser.

Atau tanpa script:

```bash
python3 -m http.server 8080
```

### Windows

```powershell
cd barca-matchday
python -m http.server 8080
```

Buka `http://localhost:8080`.

> Membuka `index.html` lewat `file://` juga bisa, tetapi service worker/PWA tidak aktif dan beberapa browser membatasi `localStorage`. Disarankan memakai server lokal.

---

## Struktur proyek

```
barca-matchday/
├── index.html                  # Kerangka aplikasi
├── manifest.webmanifest        # Manifest PWA
├── sw.js                       # Service worker (cache offline)
├── serve.sh                    # Server lokal sekali jalan
├── assets/
│   ├── css/styles.css          # Seluruh styling
│   ├── js/
│   │   ├── data.js             # Data jadwal, hasil, klasemen, berita
│   │   └── app.js              # Logika render & interaksi
│   └── img/
│       ├── crest.svg           # Logo aplikasi (stilasi, bukan crest resmi)
│       ├── icon-192.png        # Ikon PWA
│       ├── icon-512.png        # Ikon PWA
│       ├── badges/             # Badge klub 40px
│       ├── badges-lg/          # Badge klub 114px
│       └── news/               # Foto berita
└── README.md
```

---

## Sumber & pembaruan data

Data diambil dari halaman resmi FC Barcelona pada **28 November 2026, 07.30 WIB**:

- Jadwal: <https://www.fcbarcelona.com/en/football/first-team/schedule>
- Hasil: <https://www.fcbarcelona.com/en/football/first-team/results>
- Klasemen: <https://www.fcbarcelona.com/en/football/first-team/standings>
- Berita: <https://www.fcbarcelona.com/en/football/first-team/news> dan <https://www.fcbarcelona.com/en/club/news>

Semua data disimpan di `assets/js/data.js` sebagai objek `window.BARCA_DATA`. Untuk memperbarui:

1. Ambil data terbaru dari tautan di atas.
2. Sesuaikan array `fixtures`, `results`, `standings`, dan `news`.
3. Perbarui `meta.generatedLabel` dan `meta.standingsUpdated`.
4. Ganti/ tambahkan gambar di `assets/img/news/` bila perlu.

Struktur singkat satu laga:

```js
{
  id: "138412",
  ts: 1795965300000,          // kick-off dalam epoch milidetik (UTC)
  comp: "La Liga",
  stage: "Matchday 14",
  venue: "ABANCA-Riazor",
  home: "Deportivo de La Coruña",
  away: "FC Barcelona",
  homeCode: "DEP",
  awayCode: "BCN",
  url: "https://www.fcbarcelona.com/...",
  tba: false                  // true bila jam kick-off belum diumumkan
}
```

---

## Catatan

- Hitung mundur memakai zona waktu **Asia/Jakarta (WIB)**.
- Pengingat hanya menandai laga di perangkat; aplikasi tidak mengirim notifikasi push saat ditutup.
- File `.ics` memakai waktu UTC yang benar, jadi jam di kalender akan menyesuaikan zona waktu perangkat.
- Jika badge klub gagal dimuat, aplikasi menampilkan kode tiga huruf sebagai fallback.
- Untuk mengaktifkan PWA, akses lewat `http://localhost` atau HTTPS, lalu pilih “Add to Home screen”.

---

## Lisensi & atribusi

Kode aplikasi bebas digunakan untuk keperluan belajar dan proyek penggemar. Nama, crest, badge, foto, dan konten berita adalah milik **FC Barcelona** dan pemegang hak masing-masing. Proyek ini tidak menjual atau mengklaim kepemilikan atas materi tersebut.

**Visca el Barça!** 🔵🔴
