# FCB Matchday — Tracker FC Barcelona

Aplikasi web penggemar untuk memantau **FC Barcelona musim 2026/27**: hitung mundur laga berikutnya, jadwal, hasil, klasemen LaLiga, detail pertandingan, dan berita terbaru dari situs resmi klub.

Dibuat dengan HTML, CSS, dan JavaScript murni — tanpa build tool dan tanpa framework. Tersedia sebagai situs statis/PWA dan dibungkus sebagai aplikasi Android (WebView).

[![Download APK](https://img.shields.io/badge/Download%20APK-FCB%20Matchday-004D98?style=for-the-badge&logo=android&logoColor=white)](https://github.com/Alfiandi-ux/barca-matchday/releases/latest/download/FCB-Matchday.apk)
[![GitHub Release](https://img.shields.io/github/v/release/Alfiandi-ux/barca-matchday?style=for-the-badge&color=A50044&label=Release)](https://github.com/Alfiandi-ux/barca-matchday/releases)

> **Tidak resmi.** Proyek ini bukan afiliasi FC Barcelona. Data dan gambar berasal dari [fcbarcelona.com](https://www.fcbarcelona.com) dan [TheSportsDB](https://www.thesportsdb.com).

---

## Fitur

- **Matchday** — kartu laga berikutnya lengkap dengan hitung mundur, waktu WIB, venue, form 5 laga terakhir, dan profil lawan. Kartu otomatis berubah menjadi mode **LIVE** atau **SELESAI** saat data live diperbarui.
- **Detail laga** — modal detail untuk laga mendatang, live, dan selesai: skor, status, hitung mundur, venue, kompetisi, form kedua tim, pengingat, ekspor kalender, highlight, dan tautan Match Center. Mendukung data opsional `events`, `stats`, dan `lineups` bila tersedia.
- **Data live** — skor, status, jadwal, dan klasemen diperbarui otomatis dari `assets/data/live.json` (diisi GitHub Actions dari TheSportsDB). Data statis di `data.js` tetap menjadi fallback offline.
- **Jadwal** — seluruh laga tersisa, filter kompetisi (LaLiga/Champions/Lainnya) dan kandang/tandang, dikelompokkan per bulan.
- **Pengingat lokal** — tandai laga favorit. Di Android, notifikasi benar-benar dijadwalkan lewat `AlarmManager` 30 menit sebelum kick-off, termasuk setelah reboot. Di web, memakai Notification API + service worker selama aplikasi terbuka atau kembali terlihat.
- **Ekspor kalender** — unduh file `.ics` per laga (dengan alarm 30 menit) untuk Google Calendar/Apple Calendar.
- **Hasil** — hasil laga terakhir dengan skor, badge W/D/L, filter kompetisi, dan tombol detail laga.
- **Klasemen** — tabel LaLiga 20 tim, highlight Barça, zona Champions/Europa/degradasi, dan form 5 laga.
- **Skuad & statistik** — 26 pemain dengan gol, assist, menit bermain, rating, kartu, dan statistik khusus per posisi. Dilengkapi papan top skor/top assist, filter posisi, pengurutan, serta kartu detail pemain.
- **Berita** — 15 berita terbaru (tim utama + klub) dengan ringkasan Bahasa Indonesia, filter kategori, dan pencarian.
- **PWA** — bisa dipasang ke home screen dan menyimpan aset inti untuk akses offline setelah kunjungan pertama.
- **Responsif** — layout desktop, tablet, dan HP; bottom navigation khusus mobile.
- **Aksesibilitas** — navigasi keyboard, `aria-*`, focus ring, focus trap modal, dan dukungan `prefers-reduced-motion`.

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

> Membuka `index.html` lewat `file://` juga bisa, tetapi service worker/PWA dan notifikasi web tidak aktif, dan beberapa browser membatasi `localStorage`. Disarankan memakai server lokal.

---

## Struktur proyek

```
barca-matchday/
├── index.html                  # Kerangka aplikasi + modal detail laga
├── manifest.webmanifest        # Manifest PWA
├── sw.js                       # Service worker (cache offline + notifikasi)
├── serve.sh                    # Server lokal sekali jalan
├── assets/
│   ├── css/styles.css          # Seluruh styling
│   ├── data/live.json          # Payload live (dibuat GitHub Actions)
│   ├── js/
│   │   ├── data.js             # Data statis: jadwal, hasil, klasemen, berita
│   │   └── app.js              # Render, live merge, modal, notifikasi
│   └── img/
│       ├── crest.svg           # Logo aplikasi (stilasi, bukan crest resmi)
│       ├── icon-192.png        # Ikon PWA
│       ├── icon-512.png        # Ikon PWA
│       ├── badges/             # Badge klub 40px
│       ├── badges-lg/          # Badge klub 114px
│       └── news/               # Foto berita
├── tools/
│   └── update-live.mjs         # TheSportsDB → assets/data/live.json
├── .github/workflows/
│   ├── android.yml             # Build APK
│   └── update-live.yml         # Refresh data live tiap 15 menit
├── android/                    # Pembungkus WebView + notifikasi lokal
└── README.md
```

---

## Data statis

Data awal diambil dari halaman resmi FC Barcelona dan disimpan di `assets/js/data.js` sebagai objek `window.BARCA_DATA`:

- Jadwal: <https://www.fcbarcelona.com/en/football/first-team/schedule>
- Hasil: <https://www.fcbarcelona.com/en/football/first-team/results>
- Klasemen: <https://www.fcbarcelona.com/en/football/first-team/standings>
- Berita: <https://www.fcbarcelona.com/en/football/first-team/news> dan <https://www.fcbarcelona.com/en/club/news>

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

Untuk memperbarui data statis secara manual:

1. Ambil data terbaru dari tautan di atas.
2. Sesuaikan array `fixtures`, `results`, `standings`, dan `news`.
3. Perbarui `meta.generatedLabel` dan `meta.standingsUpdated`.
4. Ganti/tambahkan gambar di `assets/img/news/` bila perlu.

---

## Data live

`assets/data/live.json` adalah payload kecil yang di-merge di atas data statis:

```json
{
  "updatedAt": "2026-11-30T00:00:00.000Z",
  "source": "TheSportsDB",
  "events": [],
  "standings": [],
  "season": {}
}
```

- Klien memuat `./assets/data/live.json` setiap 60 detik (dapat diubah lewat `meta.liveRefreshSeconds`).
- Di APK, `meta.liveUrl` menunjuk ke `raw.githubusercontent.com` dan diambil lewat jembatan native `FCBAndroid.fetchJson()`.
- Event live hanya diterapkan untuk laga yang melibatkan FC Barcelona. Laga yang selesai dipindahkan dari `fixtures` ke `results`; skor, status, venue, dan form ikut diperbarui.
- Bila `live.json` gagal dimuat, aplikasi tetap memakai data statis dan indikator berubah menjadi **STATIS**.
- Indikator di ticker: **LIVE** (data segar), **SYNC** (sedang memuat), **STATIS** (offline/gagal).

### Menjalankan pembaru data

```bash
node tools/update-live.mjs --dry-run   # tampilkan hasil tanpa menulis
node tools/update-live.mjs             # tulis assets/data/live.json
```

Variabel lingkungan yang didukung:

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `THESPORTSDB_KEY` | `123` | Test key gratis TheSportsDB. Untuk produksi, isi secret/premium key. |
| `TEAM_ID` | `133739` | ID FC Barcelona (soccer) di TheSportsDB. |
| `LEAGUE_ID` | `4335` | ID Spanish La Liga. |
| `SEASON` | `2026-2027` | Musim yang diambil. |
| `MAX_RETRY_WAIT` | `90` | Batas tunggu (detik) saat kena rate limit 429. |

Skrip mengambil `eventsnext`, `eventslast`, `lookuptable`, lalu dua matchday LaLiga berikutnya. Hanya laga Barcelona yang disimpan; klasemen tetap 20 tim. Bila satu endpoint gagal, bagian lama dari `live.json` dipertahankan agar data tidak kosong.

### GitHub Actions

`.github/workflows/update-live.yml` berjalan setiap 15 menit (dan bisa dijalankan manual). Workflow menjalankan skrip lalu meng-commit `assets/data/live.json` bila isinya berubah.

Agar tidak terkena rate limit test key, tambahkan repository secret **`THESPORTSDB_KEY`** berisi API key TheSportsDB Anda. Tanpa secret, workflow memakai test key `123` yang bisa dibatasi bersama pengguna lain.

> Data live dapat tertinggal hingga ±15 menit dari pertandingan sebenarnya. Untuk skor real-time detik-per-detik, gunakan Match Center resmi.

---

## Notifikasi pengingat

Pengingat disimpan di `localStorage` (`fcb-matchday-reminders-v1`) dan dijadwalkan 30 menit sebelum kick-off.

### Android

- `ReminderScheduler.java` menjadwalkan `AlarmManager` (exact alarm bila diizinkan, fallback `setAndAllowWhileIdle`).
- `ReminderReceiver.java` menampilkan notifikasi lokal dengan channel `fcb_matchday_reminders`.
- `BootReceiver.java` memasang ulang alarm setelah reboot atau update aplikasi.
- Izin `POST_NOTIFICATIONS` diminta saat pengguna pertama kali menekan tombol pengingat. Di Android 12+, bila exact alarm tidak diizinkan, sistem memakai alarm inexact.
- Notifikasi tetap muncul meskipun aplikasi sedang ditutup, selama alarm sudah dijadwalkan.

### Web

- Memakai Notification API dan `ServiceWorkerRegistration.showNotification()`.
- Notifikasi muncul selama tab/aplikasi terbuka atau saat kembali terlihat; web tidak bisa menjadwalkan notifikasi saat browser benar-benar ditutup.
- Izin notifikasi diminta lewat gestur pengguna (klik tombol pengingat).

### Kalender

File `.ics` menyertakan `VALARM` 30 menit sebelum kick-off, sehingga Google Calendar/Apple Calendar juga mengingatkan.

---

## Build Android

APK dapat dibangun lewat GitHub Actions (`.github/workflows/android.yml`) atau langsung di Termux:

```bash
cd ~/barca-matchday
bash android/build-termux.sh
```

Kebutuhan build di Termux: OpenJDK 17/21, `aapt2`, `apksigner`, `dx`, dan `android.jar` platform 34. Skrip akan mengunduh `android.jar` bila belum tersedia. Hasil build berada di `android/build/FCB-Matchday-<versi>.apk`.

Konfigurasi penting:

- `minSdk 23`, `targetSdk 34`, `compileSdk 34`.
- Izin: `INTERNET`, `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`.
- WebView memuat `file:///android_asset/www/index.html`; aset web disalin dari root proyek saat build.

---

## Catatan

- Hitung mundur memakai zona waktu **Asia/Jakarta (WIB)**.
- Data live berasal dari TheSportsDB dan di-cache oleh GitHub Actions; klien tidak perlu API key.
- Pengingat web hanya aktif saat aplikasi terbuka/terlihat. Pengingat Android bekerja lokal tanpa koneksi.
- File `.ics` memakai waktu UTC yang benar, jadi jam di kalender menyesuaikan zona waktu perangkat.
- Jika badge klub gagal dimuat, aplikasi menampilkan kode tiga huruf sebagai fallback.
- Untuk mengaktifkan PWA, akses lewat `http://localhost` atau HTTPS, lalu pilih “Add to Home screen”.
- Statistik detail (lineup, possession, shots) belum tersedia dari free key TheSportsDB; tombol Match Center mengarah ke sumber resmi.

---

## Lisensi & atribusi

Kode aplikasi bebas digunakan untuk keperluan belajar dan proyek penggemar. Nama, crest, badge, foto, dan konten berita adalah milik **FC Barcelona** dan pemegang hak masing-masing. Data jadwal/skor live disediakan oleh **TheSportsDB**. Proyek ini tidak menjual atau mengklaim kepemilikan atas materi tersebut.

**Visca el Barça!** 🔵🔴
