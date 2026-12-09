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
| Format | Klasemen global dari semua pertandingan terkonfirmasi, dilanjutkan Main Event |
| Kategori | Single Man, Double Man, Double Woman |
| Sumber kualifikasi | Semua pertandingan yang hasilnya sudah dikonfirmasi (host komunitas maupun pemain biasa) |
| Lolos Main Event | **8 besar Beginner + 8 besar Intermediate setiap kategori** |
| Syarat lolos | Berada di 8 besar Beginner atau 8 besar Intermediate kategori |
| Kuota | Tanpa batas jumlah peserta per kategori |
| Syarat utama | Belum pernah mengikuti PORDA, PORPROV, atau PON |

**Inti konsep:** tidak ada pendaftaran khusus. Setiap pemain yang punya hasil
pertandingan terkonfirmasi pada suatu kategori langsung masuk klasemen global kategori
itu. Hasil yang sudah dikonfirmasi masuk ke klasemen; delapan besar Beginner dan
delapan besar Intermediate setiap kategori lolos ke Main Event. MPR menentukan kelas
peserta (Beginner/Intermediate), sedangkan Advanced ditampilkan sebagai informasi tanpa
slot. Syarat siapa saja yang boleh tampil di Main Event akan diumumkan menyusul.

---

## 2. Timeline

| Fase | Tanggal | Yang terjadi |
| --- | --- | --- |
| Periode klasemen | **1 Desember 2026 – 31 Maret 2027** | Pertandingan berjalan; hasil dikonfirmasi; klasemen global diperbarui |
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

- Kategori ganda dimainkan berpasangan; pasangan ditentukan saat membuat pertandingan,
  bukan saat pendaftaran (tidak ada pendaftaran khusus).
- Satu pemain boleh bermain di lebih dari satu kategori.
- Aturan gender di atas **hanya berlaku di liga/turnamen**. Pertandingan umum di luar
  turnamen bebas gender — host yang mengatur susunan pemain, termasuk putra vs putri.
- Format **Double Mix (ganda campuran)** tidak dibuka sebagai kategori liga. Format itu
  tetap tersedia untuk pertandingan umum.

---

## 4. Tanpa Pendaftaran Khusus

Tidak ada formulir atau periode pendaftaran turnamen. Pemain otomatis masuk klasemen
global suatu kategori begitu memiliki hasil pertandingan yang sudah dikonfirmasi pada
kategori tersebut — baik pertandingan yang dibuat Host Komunitas maupun pemain biasa.

Syarat umum yang tetap berlaku:

1. **Akun MATCHPOIN aktif** dan profil sudah diisi (nama, jenis kelamin, kota).
2. **Belum pernah mengikuti PORDA, PORPROV, atau PON.**
3. Pertandingan harus sah dan hasilnya sudah dikonfirmasi.

Syarat tambahan untuk tampil di **Main Event** akan diumumkan menyusul.

---

## 5. Sumber Kualifikasi: Semua Pertandingan Terkonfirmasi

Klasemen bersifat **global** dan dihitung dari:

- semua pertandingan tanpa memandang siapa pembuatnya (Host Komunitas atau pemain
  biasa) — tidak ada syarat `matches.community_id` terisi,
- hasil berstatus **confirmed**,
- pertandingan yang kategorinya sesuai dengan klasemen yang ditampilkan,
- setiap pemain/pasangan yang benar-benar bermain pada pertandingan tersebut; tidak ada
  daftar peserta terpisah.

Kelas MPR (Beginner/Intermediate) membagi kuota lolos: delapan besar Beginner dan
delapan besar Intermediate setiap kategori. Advanced (MPR 4.000+) ditampilkan sebagai
informasi tanpa slot. Kategori ganda memakai rata-rata MPR kedua pemain untuk kolom
MPR dan penentuan kelas.

---

## 6. MPR — MatchPoin Rating

MPR adalah satu-satunya rating pemain. **Setiap pemain hanya punya satu MPR**, dipakai
untuk tunggal maupun ganda.

### Aturan dasar

| Aturan | Nilai |
| --- | --- |
| Rating awal | Mengikuti kategori: Novice **1.500**, Beginner **2.500**, Intermediate **3.000**, Upper Intermediate **3.500**, Advanced **4.000**. Hanya lima pilihan ini saat memilih kategori profil; tidak ada pilihan "newbie", "low-intermediate", atau "competitive". |
| Faktor K | **130** (tetap) |
| Pembagi selisih | **1.000** |
| Laga seimbang | **+65** untuk pemenang, **−65** untuk yang kalah |
| Sifat pergerakan | Dinamis mengikuti selisih rating lawan |
| Batas | **0 – 4.999** |
| Kalibrasi | Tidak ada — MPR langsung aktif sejak kategori profil dipilih |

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

1. **MatchPoin Rating (MPR)** — untuk ganda memakai rata-rata kedua pemain
2. **Jumlah kemenangan**
3. **Selisih game**
4. **Game dimenangkan**
5. **Jumlah pertandingan**
6. **Urutan nama**

Klasemen dihitung **per kategori**. Kolom MPR adalah penentu peringkat utama; angka
kemenangan dan game hanya menjadi penentu bila MPR sama.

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
4. **Kategori ganda:** satu tim terdiri dari 2 pemain. Hasil masuk klasemen pasangan
   tersebut bila kedua pemain tercatat pada tim yang sama di pertandingan.

---

## 9. Kualifikasi Main Event

Setiap kategori menyediakan **16 slot**:

- **8 besar Beginner** (MPR < 3.000, termasuk Novice)
- **8 besar Intermediate** (MPR 3.000 – 3.999, termasuk Upper Intermediate)

Pemain dengan MPR 4.000+ masuk kelas **Advanced** dan tidak memperebutkan slot.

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

1. **Bertanding** — buat atau ikuti pertandingan pada kategori turnamen, baik sebagai
   host komunitas maupun pemain biasa. Tidak ada pendaftaran khusus.
2. **Konfirmasi hasil** — hasil dikonfirmasi pemain/admin. Hanya hasil terkonfirmasi
   yang masuk klasemen.
3. **Pantau klasemen global** — peringkat diperbarui otomatis dari semua hasil
   terkonfirmasi pada kategori tersebut.
4. Setelah masuk **8 besar Beginner atau 8 besar Intermediate kategori**, peserta
   berhak tampil di Main Event (dengan syarat tambahan yang akan diumumkan).

---

## 11. Peran Admin

- Menjaga hasil pertandingan; hasil yang belum dikonfirmasi tidak masuk klasemen.
- Menjaga agar tidak ada pasangan lawan yang bertemu lebih dari sekali.
- Menetapkan peserta Main Event setelah periode liga berakhir.

---

## 12. FAQ

**Apakah saya memilih Beginner atau Intermediate saat mendaftar?**
Tidak ada pendaftaran khusus. Kelas ditentukan otomatis dari MPR. Kuota Main Event
dibagi per kelas: 8 besar Beginner + 8 besar Intermediate setiap kategori.

**Saya pemain baru. Berapa rating awal saya?**
1.500 (Novice) bila tidak memilih kategori, atau sesuai anchor kategori yang dipilih
saat melengkapi profil.

**Apakah rating bisa turun?**
Ya. Tidak ada lantai selain 0; pemain yang terus kalah bisa turun melewati batas
kategori di bawahnya.

**Berapa pertandingan minimal untuk lolos?**
Tidak ada minimal. Selama berada di 8 besar Beginner atau 8 besar Intermediate
kategori, Anda lolos.

**Bisakah bertemu lawan yang sama dua kali?**
Tidak. Sistem menolak jadwal duplikat, baik di aplikasi maupun di database.

**Bolehkah saya ikut lebih dari satu kategori?**
Boleh. Mainkan pertandingan pada kategori mana pun; klasemen dihitung terpisah per
kategori.

**Apakah ganda campuran tersedia?**
Di liga tidak. Format ganda campuran tetap tersedia untuk pertandingan umum di luar
turnamen.

**Apakah hasil yang belum dikonfirmasi masuk klasemen?**
Tidak. Hanya hasil terverifikasi yang dihitung.

**Berapa biaya pendaftaran?**
Tidak ada biaya; tidak ada proses pendaftaran turnamen di aplikasi. Cukup bertanding
dan konfirmasi hasil.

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
