# Tutorial: Mengaktifkan Pengiriman Email Verifikasi (Resend + Supabase)

Panduan ini menyelesaikan satu masalah saja: **email verifikasi pendaftaran
tidak pernah sampai ke pemain**.

Gejalanya:

- Pemain mendaftar, melihat "Kami sudah mengirim tautan verifikasi", tetapi
  email tidak pernah masuk (termasuk di folder Spam).
- Pendaftaran ke-2 atau ke-3 di hari yang sama gagal dengan pesan
  "Terlalu banyak percobaan".
- Pemain tidak bisa masuk karena muncul "Email Anda belum diverifikasi".

Penyebabnya bukan kode aplikasi. Supabase memakai **mailer bawaan** yang
dibatasi sekitar **2 email per jam untuk seluruh project**. Karena konfirmasi
email diwajibkan, begitu kuota habis tidak ada tautan yang dikirim.

Solusinya: menyambungkan Supabase ke penyedia email sungguhan (Resend, gratis
3.000 email/bulan). Tutorial ini melakukannya dari nol.

---

## Ringkasan alur

```
1. Buat akun Resend              (5 menit)
2. Tambahkan domain di Resend    (2 menit)
3. Salin record DNS ke registrar (10 menit + tunggu propagasi)
4. Tunggu Resend bilang Verified (5 menit - 2 jam)
5. Buat API key                  (1 menit)
6. Jalankan npm run setup:smtp   (1 menit)
7. Uji kirim email sungguhan     (2 menit)
```

Total waktu aktif: sekitar 20 menit. Sisanya menunggu DNS.

---

## Sebelum mulai — yang perlu disiapkan

| Yang dibutuhkan | Nilai untuk proyek ini |
| --- | --- |
| Domain | `matchpoin.web.id` |
| Akses DNS | Nameserver aktif: `ns1.semutssh.com` … `ns4.semutssh.com` |
| Project Supabase | `flbiltsyobllkxydyufq` |
| Personal Access Token Supabase | buat di <https://supabase.com/dashboard/account/tokens> |

> **Penting soal DNS.** Nameserver yang menjawab untuk domain ini adalah
> `ns1.semutssh.com` … `ns4.semutssh.com`. Record DNS harus ditambahkan di
> **panel yang mengelola nameserver tersebut**, bukan di panel lain yang tidak
> dipakai zona ini. Kalau Anda hanya memegang panel Domainesia, pastikan dulu
> zona `matchpoin.web.id` memang dikelola di sana — record yang ditambahkan di
> panel yang salah tidak akan pernah terbaca Resend.
>
> Cek ulang kapan saja dengan:
>
> ```bash
> node --input-type=module -e 'import dns from "node:dns/promises"; console.log(await dns.resolveNs("matchpoin.web.id"))'
> ```

---

## Langkah 1 — Buat akun Resend

1. Buka <https://resend.com/signup>.
2. Daftar dengan email yang Anda pantau (mis. `matchpoin.id@gmail.com`).
3. Verifikasi email pendaftaran Resend.
4. Setelah masuk, Anda akan berada di dashboard **Overview**.

Tidak perlu memasukkan kartu kredit untuk paket gratis.

---

## Langkah 2 — Tambahkan domain

1. Di sidebar kiri, klik **Domains**.
2. Klik tombol **Add Domain**.
3. Isi domain: `matchpoin.web.id`
   - Tanpa `https://`, tanpa `www`, tanpa garis miring.
4. Region: pilih **US East (N. Virginia)** atau region terdekat yang tersedia.
5. Klik **Add**.

Resend sekarang menampilkan daftar record DNS yang harus Anda tambahkan.
**Biarkan tab ini terbuka** — Anda akan menyalin nilainya di langkah berikut.

Biasanya ada tiga kelompok record:

| Jenis | Nama (host) | Fungsi |
| --- | --- | --- |
| `MX` | `send` | menerima laporan bounce |
| `TXT` | `send` | SPF — menyatakan Resend berhak mengirim atas nama domain |
| `TXT` | `resend._domainkey` | DKIM — tanda tangan kriptografis pesan |

> Salin **persis** nilai yang ditampilkan Resend. Nilai DKIM panjang dan
> berbeda untuk setiap akun; jangan dikarang atau disalin dari tutorial lain.

---

## Langkah 3 — Tambahkan record DNS

1. Buka panel DNS di **semutssh** (tempat nameserver domain Anda).
2. Masuk ke zona DNS untuk `matchpoin.web.id`.
3. Tambahkan record satu per satu sesuai yang ditampilkan Resend:

**Record 1 — MX**

```
Type     : MX
Name     : send
Value    : feedback-smtp.<region>.amazonses.com
Priority : 10
TTL      : 3600 (atau Auto)
```

**Record 2 — TXT (SPF)**

```
Type  : TXT
Name  : send
Value : "v=spf1 include:amazonses.com ~all"
TTL   : 3600 (atau Auto)
```

**Record 3 — TXT (DKIM)**

```
Type  : TXT
Name  : resend._domainkey
Value : p=MIGfMA0GCSq...   ← salin utuh dari Resend
TTL   : 3600 (atau Auto)
```

Catatan pengisian:

- Kolom **Name** di banyak panel sudah otomatis menambahkan domain. Kalau panel
  Anda begitu, cukup isi `send` — bukan `send.matchpoin.web.id`.
- Untuk TXT, sebagian panel perlu nilai diapit tanda kutip, sebagian tidak.
  Kalau verifikasi gagal, coba cara yang satunya.
- Jangan hapus record `A` yang sudah ada (`matchpoin.web.id` → Vercel). Record
  itu yang membuat website tetap hidup.

---

## Langkah 4 — Verifikasi domain di Resend

1. Kembali ke tab **Domains** di Resend.
2. Klik tombol **Verify DNS Records**.
3. Tunggu status berubah dari `Pending` menjadi **`Verified`**.

Propagasi DNS biasanya 5–30 menit, kadang sampai 2 jam. Kalau masih `Pending`
setelah 1 jam, cek:

- Apakah record ditambahkan di nameserver yang benar (semutssh)?
- Apakah nama record tidak jadi dobel (`send.send.matchpoin.web.id`)?
- Apakah nilai TXT terpotong saat disalin?

Cek manual dari terminal:

```bash
node --input-type=module -e 'import dns from "node:dns/promises"; for (const [n,t] of [["send.matchpoin.web.id","TXT"],["resend._domainkey.matchpoin.web.id","TXT"],["send.matchpoin.web.id","MX"]]) { try { console.log(n,t,await dns.resolve(n,t)) } catch(e) { console.log(n,t,e.code) } }'
```

Ketiga record harus muncul. Kalau masih `ENODATA`/`ENOTFOUND`, DNS belum
terbaca — tunggu atau periksa panel DNS.

> **Jangan lanjut sebelum status `Verified`.** Tanpa verifikasi, Resend
> menolak mengirim dari `@matchpoin.web.id` dan langkah berikutnya akan gagal.

---

## Langkah 5 — Buat API key

1. Di sidebar Resend, klik **API Keys**.
2. Klik **Create API Key**.
3. Name: `matchpoin-supabase-smtp`
4. Permission: **Sending access**
5. Domain: batasi ke `matchpoin.web.id`
6. Klik **Add**.

Kunci akan ditampilkan **satu kali saja**, berawalan `re_`. Salin sekarang.
Kalau terlewat, buat kunci baru — tidak masalah.

---

## Langkah 6 — Sambungkan ke Supabase

Jalankan dari folder proyek. Ganti `re_xxxxx` dengan API key Anda dan
`sbp_xxxxx` dengan Personal Access Token Supabase:

```bash
SMTP_PASSWORD=re_xxxxx \
SUPABASE_ACCESS_TOKEN=sbp_xxxxx \
npm run setup:smtp
```

Keluaran yang benar:

```
Mengatur SMTP untuk project flbiltsyobllkxydyufq...
  host     : smtp.resend.com:465
  user     : resend
  pengirim : MATCHPOIN <noreply@matchpoin.web.id>

Selesai. SMTP kustom aktif — tautan verifikasi dan reset kata sandi kini dikirim lewat penyedia.
```

Skrip ini menulis konfigurasi lewat Management API, jadi **tidak perlu membuka
dashboard Supabase**. Aman dijalankan berulang. Selain kredensial SMTP, skrip
juga menaikkan batas kirim email auth dari 2 menjadi **30 email/jam** — tanpa
ini, SMTP kustom tetap dibatasi 2 email/jam dan pendaftaran ramai gagal 429.

Cek statusnya kapan saja:

```bash
npm run setup:smtp -- --check
```

Harus menampilkan `host : smtp.resend.com`, bukan `(belum diatur)`.

---

## Langkah 7 — Uji dengan email sungguhan

Jangan mengandalkan tampilan "email terkirim" saja — uji sampai emailnya benar
masuk.

1. Buka <https://matchpoin.web.id/register>.
2. Daftar dengan **alamat email yang benar-benar bisa Anda buka**.
3. Cek kotak masuk. Email dari `MATCHPOIN <noreply@matchpoin.web.id>`.
4. Klik tautannya.
5. **Hasil yang benar:** terbuka halaman **"Email Terverifikasi"**, lalu
   diarahkan ke dashboard pemain.
6. Coba masuk dengan akun itu di <https://matchpoin.web.id/login>.

Kalau email belum sampai, tekan tombol **"Kirim Ulang Tautan Verifikasi"** di
halaman pendaftaran. Tombol ini punya jeda 60 detik agar kuota tidak habis.

### Kalau email masuk ke folder Spam

Tambahkan record DMARC supaya pengirim dipercaya. Saat ini domain belum punya
record DMARC sama sekali:

```
Type  : TXT
Name  : _dmarc
Value : "v=DMARC1; p=none; rua=mailto:matchpoin.id@gmail.com"
```

`p=none` hanya memantau, tidak menolak email — aman sebagai langkah awal.

---

## Langkah 8 — Verifikasi akhir

```bash
npm run audit:auth
```

Semua baris harus `OK`, terutama:

```
[OK  ] SMTP pengiriman email: smtp.resend.com:465 sebagai resend (pengirim noreply@matchpoin.web.id)
[OK  ] Konfirmasi email: wajib — pastikan SMTP terisi supaya email verifikasi benar-benar terkirim
```

Kalau masih `[FAIL] SMTP pengiriman email`, berarti `npm run setup:smtp` belum
berhasil — ulangi Langkah 6.

---

## Masalah yang sering muncul

| Gejala | Penyebab | Perbaikan |
| --- | --- | --- |
| Resend tetap `Pending` > 2 jam | Record ditambahkan di registrar, bukan di nameserver semutssh | Pindahkan record ke panel DNS semutssh |
| `setup:smtp` bilang "Gagal menyimpan (HTTP 401)" | `SUPABASE_ACCESS_TOKEN` salah atau kedaluwarsa | Buat token baru di halaman Account Tokens |
| Email terkirim tapi ditolak (`550`) | Domain belum `Verified` di Resend | Selesaikan Langkah 4 |
| Masih "Terlalu banyak percobaan" | Batas email auth masih 2/jam | Jalankan `npm run setup:smtp` lalu pastikan `--check` menampilkan `batas email : 30 per jam` |
| Tautan membuka "Tautan Tidak Valid" | Tautan dibuka di browser berbeda, atau sudah kedaluwarsa | Buka di browser yang sama saat mendaftar, atau minta tautan baru |
| Pemain bilang email tidak ada, padahal terkirim | Masuk folder Spam/Promosi | Tambahkan record DMARC di atas, minta pemain menandai "Bukan spam" |

---

## Checklist ringkas

- [ ] Akun Resend dibuat dan emailnya diverifikasi
- [ ] Domain `matchpoin.web.id` ditambahkan di Resend
- [ ] Record MX `send` ditambahkan di DNS semutssh
- [ ] Record TXT `send` (SPF) ditambahkan
- [ ] Record TXT `resend._domainkey` (DKIM) ditambahkan
- [ ] Status domain di Resend = **Verified**
- [ ] API key `re_...` dibuat
- [ ] `npm run setup:smtp` dijalankan dan sukses
- [ ] `npm run setup:smtp -- --check` menampilkan `smtp.resend.com`
- [ ] `npm run audit:auth` → 0 gagal
- [ ] Uji daftar dengan email sungguhan → email masuk → tautan berfungsi
- [ ] (Opsional) Record DMARC ditambahkan
