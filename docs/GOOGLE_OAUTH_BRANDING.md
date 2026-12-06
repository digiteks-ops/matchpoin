# Branding Google OAuth — "Lanjutkan ke MatchPoin"

Dokumen ini menjelaskan cara mengubah teks di layar login Google dari

> Lanjutkan ke `flbiltsyobllkxydyufq.supabase.co`

menjadi

> Lanjutkan ke **MatchPoin**

## STATUS SEKARANG — branding di project `202378552311`

OAuth client sudah dipindah ke project milik sendiri (`matchpoin.id@gmail.com`).
Tidak perlu memilih project lagi. Buka langsung:

<https://console.cloud.google.com/auth/branding?project=202378552311>

Yang harus dikerjakan, berurutan:

1. **Search Console** → verifikasi `matchpoin.web.id` pakai akun `matchpoin.id@gmail.com`
   (meta tag sudah live, tinggal klik Verify)
2. **Branding** → isi semua field → **Save**
3. **Audience** → **Publish app** (bila masih Testing)
4. **Branding** → **Verify Branding** → tunggu status *Ready to publish*
5. **Branding** → **Publish branding**

> Project lama `79069845555` sudah ditinggalkan: tidak bisa diakses akun mana pun
> (`resourcemanager.projects.get` Missing). Riwayat lengkap ada di
> `GCP_MIGRATION_RUNBOOK.md`.

## Kenapa muncul domain Supabase?

`flbiltsyobllkxydyufq` adalah **project ref** Supabase, bukan nama aplikasi. Teks pada
layar persetujuan Google diambil dari konfigurasi
**Google Auth Platform (OAuth consent screen)** di Google Cloud project yang memiliki
OAuth Client ID yang dipakai Supabase.

- OAuth Client ID aktif: `202378552311-cu5mhct6ieftad3c99hes5iqkt1ma2dv.apps.googleusercontent.com`
- Google Cloud project number: `202378552311` (akun `matchpoin.id@gmail.com`)
- Redirect URI yang wajib terdaftar:
  `https://flbiltsyobllkxydyufq.supabase.co/auth/v1/callback`

> Client ID lama `79069845555-alnoj7…` sudah **tidak dipakai** (project-nya tidak
> bisa diakses siapa pun). Lihat `GCP_MIGRATION_RUNBOOK.md`.

Tidak ada kode aplikasi yang mengatur teks tersebut, jadi **project ref tidak perlu
dan tidak bisa diganti**. Yang diperbaiki adalah branding OAuth-nya.

### PENTING — mengisi App name saja TIDAK cukup

Google **hanya menampilkan App name + logo setelah brand verification lolos dan
di-publish**. Selama brand belum terverifikasi, Google menampilkan **domain
registrable dari redirect URI**, yaitu `flbiltsyobllkxydyufq.supabase.co`
(registrable domain-nya `supabase.co`).

Sumber:

- Google, *Manage OAuth App Branding* — "Brand verification applies to every app
  that wants its name and logo shown. Without it, users see only your application
  domain."
- Supabase, *Login with Google* — "Verify your application's brand … Brand
  verification is not automatic and may take a few business days."
- Google Developer Forums (Brand verification) — untuk app yang belum terverifikasi,
  string yang tampil diturunkan dari entri *Authorized domains*, bukan dari App name.

Jadi urutan yang benar:

```
isi Branding → Verify Branding → status "Ready to publish" → Publish branding
```

Bukan sekadar `Audience → Publish app`. `Publish app` hanya memindahkan status
Testing → In production; ia **tidak** membuat nama tampil.

## Nilai yang dipakai

| Field | Nilai |
|---|---|
| App name | `MatchPoin` |
| User support email | `matchpoin.id@gmail.com` |
| Developer contact email | `matchpoin.id@gmail.com` |
| App logo | `public/icons/icon-512.png` (512×512, square) |
| Application home page | `https://matchpoin.web.id` |
| Privacy policy | `https://matchpoin.web.id/privacy` |
| Terms of service | `https://matchpoin.web.id/terms` |
| Authorized domain | `matchpoin.web.id` |
| Scopes | `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` |

## Langkah 1 — Verifikasi domain di Google Search Console

Wajib, karena Google hanya menerima *authorized domain* yang sudah diverifikasi.

### Status: dua meta tag sudah live ✅

Token aktif: `X9Nrx5IK8PJd4P0Rd3nVWnSBM7EQ4vnTTXQ69IC-BkI` (akun `matchpoin.id@gmail.com`).
Token lama: `qhu2nLCcvz68RFvbA9U-OwUsFnEQepvmMORkiM7ewBo` (akun sebelumnya).

Keduanya ditanam di `src/app/layout.tsx` — token baru sebagai
`metadata.verification.google`, token lama lewat `metadata.verification.other` —
dan sudah ter-deploy ke produksi. Terverifikasi live di
<https://matchpoin.web.id> (keduanya di dalam `<head>`, sebelum `<body>`):

```html
<meta name="google-site-verification" content="X9Nrx5IK8PJd4P0Rd3nVWnSBM7EQ4vnTTXQ69IC-BkI"/>
<meta name="google-site-verification" content="qhu2nLCcvz68RFvbA9U-OwUsFnEQepvmMORkiM7ewBo"/>
```

Token lama sengaja dibiarkan: properti Search Console terikat ke akun Google yang
memverifikasinya, jadi menghapusnya akan membatalkan verifikasi properti lama.

Karena itu gunakan metode **HTML tag** (bukan DNS TXT):

1. Buka <https://search.google.com/search-console>
2. **Add property** → **URL prefix** → `https://matchpoin.web.id`
3. Pilih metode **HTML tag** → Google akan mendeteksi meta tag di atas otomatis
4. Klik **Verify**

> Catatan: properti bertipe **Domain** hanya bisa diverifikasi lewat DNS TXT.
> Kalau Google menolak URL prefix untuk *authorized domain*, tambahkan TXT
> `google-site-verification=X9Nrx5IK8PJd4P0Rd3nVWnSBM7EQ4vnTTXQ69IC-BkI`
> di panel DNS (nameserver `*.semutssh.com`), lalu verifikasi properti Domain.

Cek TXT yang sudah ada:

```powershell
Resolve-DnsName -Name matchpoin.web.id -Type TXT
```

## Langkah 2 — Isi Branding di Google Cloud Console

<https://console.cloud.google.com/auth/overview?project=202378552311>

1. Menu **Google Auth Platform → Branding**
2. Isi App name, support email, logo, home page, privacy, terms
3. **Authorized domains** → tambah `matchpoin.web.id`
4. Save

## Langkah 3 — Cek Data Access

**Google Auth Platform → Data Access** harus hanya berisi:

- `openid`
- `.../auth/userinfo.email`
- `.../auth/userinfo.profile`

Ketiganya **non-sensitive**, jadi tidak perlu review Google. Jangan tambahkan scope
sensitive (mis. `gmail.readonly`) karena akan memicu verifikasi berhari-hari.

## Langkah 4 — Publish + VERIFY BRANDING (dua langkah berbeda)

Ini bagian yang paling sering salah dipahami. Ada **dua** tombol:

| Tombol | Lokasi | Efek |
|---|---|---|
| **Publish app** | Audience | Testing → In production (siapa saja boleh login) |
| **Verify Branding** | Branding | Meminta Google memverifikasi nama + logo |
| **Publish branding** | Branding | Menampilkan nama + logo ke pengguna |

Urutannya:

1. **Audience → Publish app** → status jadi *In production*
2. **Branding → Verify Branding** → tunggu status jadi *Ready to publish*
   (Google menyebut "beberapa menit"; praktiknya bisa sampai beberapa hari kerja)
3. **Branding → Publish branding** → baru nama `MatchPoin` tampil

Sebelum langkah 3 selesai, layar login **tetap** menampilkan
`flbiltsyobllkxydyufq.supabase.co`. Ini bukan bug.

### Syarat lolos Verify Branding

- App name **harus sama dengan brand di home page**. Situs menampilkan
  `MATCHPOIN` dan `MatchPoin`; pakai `MatchPoin` agar cocok.
- Home page, privacy, terms harus bisa diakses publik → sudah ✅ (HTTP 200).
- `matchpoin.web.id` harus terverifikasi sebagai pemilik di Search Console → Langkah 1.
- Logo harus kotak (1:1). `public/icons/icon-512.png` sudah 512×512 ✅.
- Upload logo baru pada app External yang sudah production **memicu verifikasi ulang**.

### Catatan tentang App name

App name yang dipakai Google adalah nilai di field **Branding → App name**, bukan
nama project Google Cloud. Mengganti nama project di console tidak berpengaruh.

## Langkah 5 — Cek OAuth Client

**Google Auth Platform → Clients** → buka client `202378552311-cu5mhct6ieftad3c99hes5iqkt1ma2dv`.

**Authorized redirect URIs** wajib berisi tepat:

```
https://flbiltsyobllkxydyufq.supabase.co/auth/v1/callback
```

**Authorized JavaScript origins** (opsional):

```
https://matchpoin.web.id
```

## Langkah 6 — Tes

1. Buka jendela **incognito**
2. Buka <https://matchpoin.web.id/login>
3. Klik **Sign in with Google**
4. Layar persetujuan harus menampilkan **"Lanjutkan ke MatchPoin"** + logo

Jika masih muncul domain Supabase: pastikan sudah *In production*, domain sudah
terverifikasi, dan tunggu hingga 24 jam (propagasi cache Google).

## Catatan konfigurasi Supabase (sudah benar)

Diverifikasi via Management API:

- `site_url` = `https://matchpoin.web.id` ✅
- `uri_allow_list` mencakup `https://matchpoin.web.id/**`, `https://matchpoin.vercel.app/**`,
  `http://localhost:3000/**` ✅
- Google provider aktif ✅

## Alternatif berbayar

**Supabase Custom Domain** (add-on project Pro, ±$10/bulan) memberi
`auth.matchpoin.web.id`, sehingga domain `*.supabase.co` hilang sepenuhnya dari
alur auth. Tidak diperlukan bila branding Google sudah benar.
