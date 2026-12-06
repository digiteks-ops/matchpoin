# RUNBOOK — Pindah Google OAuth ke project milik sendiri

## STATUS: SELESAI (pertukaran client) — sisa: branding

| Item | Nilai |
|---|---|
| Project Google Cloud baru | number **`202378552311`** (di bawah `matchpoin.id@gmail.com`) |
| Client ID aktif | `202378552311-cu5mhct6ieftad3c99hes5iqkt1ma2dv.apps.googleusercontent.com` |
| Client ID lama (arsip) | `79069845555-alnoj7bv9p2qljtrp1mebsfdsvarve78` — tidak dipakai lagi |
| Supabase | sudah memakai client baru, terverifikasi via endpoint `authorize` |
| Redirect URI | `https://flbiltsyobllkxydyufq.supabase.co/auth/v1/callback` — diterima Google |

Verifikasi yang sudah dijalankan (semua lulus):

```powershell
node scripts/google-oauth-client.mjs preflight <client-baru>  # LULUS
node scripts/google-oauth-client.mjs backup                   # arsip client lama
node scripts/google-oauth-client.mjs set <id> <secret>        # ditukar
node scripts/google-oauth-client.mjs check <client-baru>      # MATCH
```

Pemeriksaan endpoint `authorize` Supabase → Google:

- `client_id` yang dipakai = client baru ✅
- `redirect_uri` = callback Supabase ✅
- tidak ada `redirect_uri_mismatch`, `invalid_client`, `deleted_client`, `Access blocked` ✅
- berhasil mencapai halaman sign-in Google ✅

**Langkah yang tersisa: branding di project `202378552311`.** Lihat
`GOOGLE_OAUTH_BRANDING.md`. Selama brand belum terverifikasi, teks di layar login
tetap menampilkan `flbiltsyobllkxydyufq.supabase.co` — itu normal.

### Kalau perlu rollback

```powershell
node scripts/google-oauth-client.mjs restore
```

Client lama masih aktif di Google (project `79069845555`), jadi `restore` akan
mengembalikan login persis seperti sebelum pertukaran.

---

## Latar belakang (arsip keputusan)

Status awal: project lama `79069845555` **tidak bisa diakses** dari akun mana pun yang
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

<https://console.cloud.google.com/auth/overview?project=202378552311> → **Get Started**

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
<meta name="google-site-verification" content="X9Nrx5IK8PJd4P0Rd3nVWnSBM7EQ4vnTTXQ69IC-BkI"/>
<meta name="google-site-verification" content="qhu2nLCcvz68RFvbA9U-OwUsFnEQepvmMORkiM7ewBo"/>
```

## Langkah 6 — Branding + publish

<https://console.cloud.google.com/auth/branding?project=202378552311>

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
https://console.cloud.google.com/invitation?project=202378552311&account=aabdiar@gmail.com&memberEmail=aabdiar@gmail.com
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
