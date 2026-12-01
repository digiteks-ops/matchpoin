# Liga Tennis Season 1 Makassar

Dokumen ini menjelaskan aturan, alur, dan sistem penilaian **Liga Tennis Season 1
Makassar** yang dijalankan di platform MATCHPOIN. Seluruh angka di bawah diambil dari
satu sumber kode (`src/lib/tournaments/league-core.mjs` dan
`src/lib/rating/mpr-core.mjs`) agar tidak ada perbedaan antara penjelasan, tampilan
aplikasi, dan perhitungan server.

---

## 1. Ringkasan

| Item | Keterangan |
| --- | --- |
| Nama liga | Liga Tennis Season 1 Makassar |
| Musim | Season 1 2027 |
| Platform | MATCHPOIN (matchpoin.web.id) |
| Format | Kualifikasi lewat pertandingan Host Komunitas, dilanjutkan Main Event |
| Kategori | Single Man, Double Man, Double Woman |
| Sumber kualifikasi | Pertandingan yang dicatat Host Komunitas dan hasilnya sudah dikonfirmasi |
| Lolos Main Event | **8 besar Beginner + 8 besar Intermediate setiap kategori** |
| Syarat lolos | Berada di 8 besar Beginner atau 8 besar Intermediate kategori |
| Kuota | Tanpa batas jumlah peserta per kategori |
| Syarat utama | Belum pernah mengikuti PORDA, PORPROV, atau PON |

**Inti konsep:** pemain mendaftar untuk eligibility, lalu bertanding di pertandingan
yang dicatat Host Komunitas. Hasil yang sudah dikonfirmasi masuk ke klasemen
kualifikasi; delapan besar Beginner dan delapan besar Intermediate setiap kategori
lolos ke Main Event. MPR menentukan kelas peserta (Beginner/Intermediate), sedangkan
Advanced ditampilkan sebagai informasi tanpa slot.

---

## 2. Timeline

| Fase | Tanggal | Yang terjadi |
| --- | --- | --- |
| Pendaftaran | **1 – 31 Desember 2026** | Pemain memilih kategori, mengisi pasangan (untuk ganda), konfirmasi syarat, dan bergabung ke grup WhatsApp liga |
| Verifikasi admin | Desember 2026 | Admin menerima atau menolak pendaftaran; kuota tidak dibatasi |
| Periode liga | **1 Januari – 31 Maret 2027** | Pertandingan berjalan; hasil diverifikasi; klasemen diperbarui |
| Penutupan klasemen | 31 Maret 2027 | Peringkat akhir kualifikasi per kategori dikunci |
| Main Event | **3 - 4 April 2027** | 8 peserta/tim teratas tiap kategori bertanding |

---

## 3. Kategori Pertandingan

| Kategori | Format | Peserta | Aturan gender |
| --- | --- | --- | --- |
| **Single Man** | Tunggal | 1 pemain | Khusus pemain putra |
| **Double Man** | Ganda | 2 pemain per tim | Khusus pemain putra |
| **Double Woman** | Ganda | 2 pemain per tim | Khusus pemain putri |

Catatan:

- Kategori ganda wajib memilih pasangan saat mendaftar; kategori tunggal tidak boleh
  memilih pasangan.
- Satu pemain boleh mendaftar di lebih dari satu kategori (mis. Single Man dan
  Double Man), tetapi hanya satu kali per kategori.
- Aturan gender di atas **hanya berlaku di liga/turnamen**. Pertandingan umum di luar
  turnamen bebas gender — host yang mengatur susunan pemain, termasuk putra vs putri.
- Format **Double Mix (ganda campuran)** tidak dibuka sebagai kategori liga. Format itu
  tetap tersedia untuk pertandingan umum.

---

## 4. Syarat & Cara Mendaftar

1. **Akun MATCHPOIN aktif** dan profil sudah diisi (nama, jenis kelamin, kota).
2. **Belum pernah mengikuti PORDA, PORPROV, atau PON.** Pernyataan ini dicentang saat
   mendaftar dan menjadi dasar verifikasi admin.
3. **Nomor WhatsApp aktif** — dipakai untuk koordinasi jadwal dan tautan grup liga.
4. Pilih kategori, lalu pilih pasangan bila kategori ganda.
5. Tunggu persetujuan admin. Status pendaftaran: `Menunggu` → `Diterima` atau `Ditolak`.
   Pendaftaran yang ditolak boleh diajukan ulang.

Pendaftaran hanya bisa dilakukan di dalam periode **1 – 31 Desember 2026 (WITA)**.

---

## 5. Sumber Kualifikasi: Pertandingan Host Komunitas

Turnamen adalah **main event** dari pertandingan kualifikasi yang dicatat Host
Komunitas. Klasemen kualifikasi dihitung dari:

- pertandingan dengan `matches.community_id` terisi (dicatat Host Komunitas),
- hasil berstatus **confirmed**,
- peserta yang sudah terdaftar dan diterima di kategori tersebut.

Kelas MPR (Beginner/Intermediate) membagi kuota lolos: delapan besar Beginner dan
delapan besar Intermediate setiap kategori. Advanced (MPR 1600+) ditampilkan sebagai
informasi tanpa slot. Kategori ganda memakai rata-rata MPR kedua pemain untuk kolom
MPR dan penentuan kelas.

---

## 6. MPR — MatchPoin Rating

MPR adalah satu-satunya rating pemain. **Setiap pemain hanya punya satu MPR**, dipakai
untuk tunggal maupun ganda.

### Aturan dasar

| Aturan | Nilai |
| --- | --- |
| Rating awal | Mengikuti kategori: Novice **1.500**, Beginner **2.500**, Intermediate **3.500**, Advanced **4.000**. Hanya empat pilihan ini saat mendaftar; tidak ada pilihan "competitive". |
| Faktor K | **130** (tetap) |
| Pembagi selisih | **1.000** |
| Laga seimbang | **+65** untuk pemenang, **−65** untuk yang kalah |
| Sifat pergerakan | Dinamis mengikuti selisih rating lawan |
| Batas | **0 – 4.999** |
| Kalibrasi | Tidak ada — MPR langsung aktif sejak pendaftaran |

### Pergerakan dinamis

Rumus: `E_A = 1 / (1 + 10 ^ ((R_B − R_A) / 1000))` dan
`Delta A = ROUND(130 × (S_A − E_A))`.

- Menang melawan lawan **lebih tinggi** → poin lebih besar dari **+65**.
- Menang melawan lawan **lebih rendah** → poin lebih kecil dari +65.
- Kalah dari lawan **lebih rendah** → minus lebih besar dari **−65**.
- Kalah dari lawan **lebih tinggi** → minus lebih kecil dari 65.
- Perubahan selalu **nol-sum** sebelum clamp: poin yang didapat pemenang sama dengan yang
  hilang dari lawan.
- Hanya menang/kalah yang dihitung. Skor game, persentase game, selisih set, dan margin
  **tidak** memengaruhi MPR.

### Kategori MPR

| Kategori | Rentang |
| --- | --- |
| Novice | 0 – 1.999 |
| Beginner | 2.000 – 2.999 |
| Intermediate | 3.000 – 3.499 |
| Upper Intermediate | 3.500 – 3.999 |
| Advanced | 4.000 – 4.999 |

Kelas kualifikasi liga tetap tiga filter: Novice + Beginner masuk **Beginner**,
Intermediate + Upper Intermediate masuk **Intermediate**, Advanced masuk **Advanced**.

### Ganda

MPR tim = rata-rata MPR kedua pemain. Kedua rekan menerima perubahan poin yang sama
besar. Hanya menang/kalah yang dihitung; pertandingan **walkover** dan **dibatalkan**
tidak mengubah MPR.

---

## 7. Format Laga & Urutan Klasemen (Berbasis MPR)

Tidak ada sistem poin liga terpisah (tidak ada poin menang 3 / kalah 0). Baik **Liga Turnamen** maupun **Pertandingan Umum** semuanya dinilai dan diurutkan menggunakan **MatchPoin Rating (MPR)**.

Urutan klasemen kualifikasi (dari prioritas tertinggi):

1. **Jumlah kemenangan**
2. **Selisih game**
3. **Game dimenangkan**
4. **Jumlah pertandingan**
5. **Urutan nama**

Klasemen dihitung **per kategori**. Kolom MPR ditampilkan sebagai informasi, bukan
penentu peringkat kualifikasi.

Pertandingan memakai format **race to 8** (setiap game dihitung, bukan set). Pertandingan walkover (WO) dicatat dengan skor `8 – 0` / `0 – 8` dan tidak mengubah MPR.

---

## 8. Aturan Pertandingan Liga

1. **Satu lawan maksimal satu kali.** Setiap peserta hanya boleh dipertemukan dengan
   lawan yang sama **1×** selama liga. Jadwal atau tantangan duplikat ditolak dengan
   pesan: *"Setiap peserta hanya boleh bertemu lawan yang sama maksimal 1x. Pasangan ini
   sudah pernah dijadwalkan di liga ini."* Aturan ini dijaga di aplikasi **dan** di
   database (trigger), sehingga dua jadwal yang dibuat hampir bersamaan tetap ditolak.
2. **Hasil harus dikonfirmasi.** Hasil yang masih menunggu konfirmasi tidak dihitung di
   klasemen kualifikasi.
3. **Jadwal yang dibatalkan boleh dijadwalkan ulang** — pertandingan berstatus
   `cancelled` tidak dihitung sebagai pertemuan.
4. **Kategori ganda:** satu tim terdiri dari 2 pemain; kedua pemain harus terdaftar pada
   entry yang sama agar hasilnya masuk klasemen kualifikasi.

---

## 9. Kualifikasi Main Event

Setiap kategori menyediakan **16 slot**:

- **8 besar Beginner** (MPR < 1100)
- **8 besar Intermediate** (MPR 1100 – 1599)

Pemain dengan MPR 1600+ masuk kelas **Advanced** dan tidak memperebutkan slot.

Syarat sah:

1. Berada di peringkat 1–8 kelasnya pada kategori tersebut, **dan**
2. Hasil pertandingannya sudah dikonfirmasi.

Peringkat ditentukan oleh **MatchPoin Rating (MPR) tertinggi**. Jumlah kemenangan,
selisih game, dan game dimenangkan hanya menjadi penentu bila MPR sama. Tidak ada
syarat minimal 17 pertandingan.

Contoh: kategori Double Man diikuti banyak tim. Delapan tim Beginner teratas dan
delapan tim Intermediate teratas pada klasemen kualifikasi Double Man lolos ke Main
Event.

---

## 10. Alur Pemain di Aplikasi

1. **Daftar** di halaman `/tournaments` atau `/league` — pilih kategori, pasangan, isi
   WhatsApp, centang pernyataan PORDA, lalu kirim.
2. **Menunggu verifikasi admin.** Setelah diterima, peserta tampil di daftar peserta dan
   klasemen kategori.
3. **Bertanding lewat Host Komunitas** — Host Komunitas mencatat pertandingan dan
   hasilnya. Hasil dikonfirmasi pemain/admin.
4. **Pantau klasemen kualifikasi** — peringkat diperbarui dari hasil yang sudah
   dikonfirmasi.
5. Setelah masuk **8 besar Beginner atau 8 besar Intermediate kategori**, peserta
   berhak tampil di Main Event.

---

## 11. Peran Admin

- Menerima atau menolak pendaftaran (termasuk verifikasi pasangan dan aturan gender).
- Membuat jadwal pertandingan liga bila diperlukan.
- Memverifikasi hasil pertandingan; hasil yang belum terverifikasi tidak masuk klasemen.
- Menjaga agar tidak ada pasangan lawan yang bertemu lebih dari sekali.
- Menetapkan peserta Main Event setelah periode liga berakhir.

---

## 12. FAQ

**Apakah saya memilih Beginner atau Intermediate saat mendaftar?**
Tidak. Kelas ditentukan otomatis dari MPR. Kuota Main Event dibagi per kelas:
8 besar Beginner + 8 besar Intermediate setiap kategori.

**Saya pemain baru. Berapa rating awal saya?**
1000 — otomatis masuk kelas Beginner.

**Apakah rating bisa turun?**
Ya. Tidak ada lantai; pemain yang terus kalah bisa turun di bawah 1000.

**Berapa pertandingan minimal untuk lolos?**
Tidak ada minimal. Selama berada di 8 besar Beginner atau 8 besar Intermediate
kategori, Anda lolos.

**Bisakah bertemu lawan yang sama dua kali?**
Tidak. Sistem menolak jadwal duplikat, baik di aplikasi maupun di database.

**Bolehkah saya ikut lebih dari satu kategori?**
Boleh, satu pendaftaran per kategori. Contoh: Single Man dan Double Man.

**Apakah ganda campuran tersedia?**
Di liga tidak. Format ganda campuran tetap tersedia untuk pertandingan umum di luar
turnamen.

**Apakah hasil yang belum dikonfirmasi masuk klasemen?**
Tidak. Hanya hasil terverifikasi yang dihitung.

**Berapa biaya pendaftaran?**
Tidak ada biaya yang dipungut sistem; seluruh proses pendaftaran di aplikasi gratis.

---

## 13. Kontak & Tautan

| Keperluan | Tautan |
| --- | --- |
| Chat admin | https://wa.me/6285128066022 |
| Grup WhatsApp liga | https://chat.whatsapp.com/Lea6qDW5yuNAU5YruHALTV |
| Halaman liga | `/league` |
| Daftar kategori & aturan | `/tournaments` |
| Leaderboard turnamen | `/tournaments` (bagian Leaderboard Turnamen) |
| Papan peringkat pemain | `/leaderboard` |

---

*Angka pada dokumen ini mengikuti konfigurasi aplikasi. Bila panitia mengubah aturan,
ubah `src/lib/tournaments/league-core.mjs` dan `src/lib/rating/mpr-core.mjs` agar
dokumen, aplikasi, dan perhitungan server tetap konsisten.*
