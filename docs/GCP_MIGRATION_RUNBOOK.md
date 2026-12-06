# RUNBOOK — Pindah Google OAuth ke project milik sendiri

Status: project lama `79069845555` **tidak bisa diakses** dari akun mana pun yang
tersedia (dikonfirmasi: `resourcemanager.projects.get` Missing). Pemiliknya tidak
diketahui. Jangan buang waktu mengejarnya.

Login Google saat ini **tetap jalan** karena Supabase menyimpan Client ID + Secret.
Risikonya: pemilik tak dikenal itu bisa menghapus project kapan saja, dan saat itu
login Google seluruh pengguna MATCHPOIN mati. Karena itu pindah ke project sendiri.

## Keputusan akun

| Peran | Akun |
|---|---|
| Owner utama (tempat project dibuat) | `matchpoin.id@gmail.com` |
| Owner cadangan (wajib, jangan dilewat) | `aabdiar@gmail.com` |

Dua-duanya harus Owner. Pelajaran dari project lama: satu owner saja = risiko
kehilangan akses permanen.

## Langkah 1 — Buat project

Login `matchpoin.id@gmail.com` → <https://console.cloud.google.com> → **New Project**

- Project name: `MatchPoin`
- Catat **Project ID** dan **Project number** yang muncul

## Langkah 2 — Konfigurasi Google Auth Platform

<https://console.cloud.google.com/auth/overview> → **Get Started**

- App name: `MatchPoin`
- User support email: `matchpoin.id@gmail.com`
- Audience: **External**
- Developer contact: `matchpoin.id@gmail.com`
- Setujui policy → **Create**

## Langkah 3 — Buat OAuth client

**Clients → Create client** → Application type **Web application**

- Name: `MatchPoin Web`
- Authorized JavaScript origins: `https://matchpoin.web.id`
- Authorized redirect URIs:

  ```
  https://flbiltsyobllkxydyufq.supabase.co/auth/v1/callback
  ```

  Wajib persis: tanpa garis miring di akhir, tanpa spasi.

**Copy Client ID dan Client Secret sekarang.** Secret tidak ditampilkan lagi.

## Langkah 4 — Kirim ke agent

```
Client ID: ...apps.googleusercontent.com
Client Secret: GOCSPX-...
```

Agent akan menjalankan, berurutan:

```powershell
node scripts/google-oauth-client.mjs preflight <CLIENT_ID>   # uji dulu, wajib LULUS
node scripts/google-oauth-client.mjs backup                   # simpan yang aktif
node scripts/google-oauth-client.mjs set <CLIENT_ID> <SECRET> # tukar
node scripts/google-oauth-client.mjs check                    # verifikasi
```

`preflight` memanggil endpoint authorize Google dan membedakan `invalid_client`,
`redirect_uri_mismatch`, dan client nonaktif. Kalau GAGAL, client TIDAK ditukar,
jadi login pengguna tidak pernah ikut mati. `restore` mengembalikan dari backup.

## Langkah 5 — Verifikasi domain di Search Console

**Harus login dengan akun yang sama** (`matchpoin.id@gmail.com`), karena Google
mengaitkan pengecekan *authorized domain* ke akun yang mengajukan branding.

<https://search.google.com/search-console> → **Add property** → **URL prefix** →
`https://matchpoin.web.id` → metode **HTML tag** → **Verify**

Meta tag sudah live di produksi:

```html
<meta name="google-site-verification" content="qhu2nLCcvz68RFvbA9U-OwUsFnEQepvmMORkiM7ewBo"/>
```

## Langkah 6 — Branding + publish

<https://console.cloud.google.com/auth/branding>

| Field | Isi |
|---|---|
| App name | `MatchPoin` |
| User support email | `matchpoin.id@gmail.com` |
| App logo | `public/icons/icon-512.png` (512×512, kotak) |
| Home page | `https://matchpoin.web.id` |
| Privacy policy | `https://matchpoin.web.id/privacy` |
| Terms of service | `https://matchpoin.web.id/terms` |
| Authorized domains | `matchpoin.web.id` |
| Developer contact | `matchpoin.id@gmail.com` |

Lalu berurutan:

1. **Save**
2. **Audience → Publish app** (Testing → In production)
3. **Branding → Verify Branding** → tunggu status **Ready to publish**
4. **Branding → Publish branding** ← baru nama `MatchPoin` tampil

## Langkah 7 — Tambahkan owner cadangan

**IAM & Admin → IAM → GRANT ACCESS**

- New principal: `aabdiar@gmail.com`
- Role: **Owner**
- Save

Lalu terima undangan lewat URL langsung (email undangan sering tidak sampai):

```
https://console.cloud.google.com/invitation?project=<PROJECT_ID>&account=aabdiar@gmail.com&memberEmail=aabdiar@gmail.com
```

## Langkah 8 — Setelah semuanya stabil

- Uji login Google di incognito di <https://matchpoin.web.id/login>
- Pastikan login email/password juga masih jalan
- Baru setelah itu project lama boleh ditinggalkan (tidak perlu dihapus — Anda
  memang tidak punya akses)

## Yang JANGAN dilakukan

- Jangan hapus/nonaktifkan OAuth client lama sebelum client baru terbukti LULUS
  `preflight` dan login incognito berhasil.
- Jangan upload logo baru setelah **Publish branding** — memicu verifikasi ulang.
- Jangan buat project di akun ketiga (`digitalteknosolution@gmail.com`) — akun itu
  terbukti tidak punya akses apa pun ke project lama.
