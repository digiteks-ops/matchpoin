# Branding Google OAuth — "Lanjutkan ke MatchPoin"

Dokumen ini menjelaskan cara mengubah teks di layar login Google dari

> Lanjutkan ke `flbiltsyobllkxydyufq.supabase.co`

menjadi

> Lanjutkan ke **MatchPoin**

## Kenapa muncul domain Supabase?

`flbiltsyobllkxydyufq` adalah **project ref** Supabase, bukan nama aplikasi. Teks pada
layar persetujuan Google diambil **sepenuhnya** dari konfigurasi
**Google Auth Platform (OAuth consent screen)** di Google Cloud project yang memiliki
OAuth Client ID yang dipakai Supabase.

- OAuth Client ID: `79069845555-alnoj7bv9p2qljtrp1mebsfdsvarve78.apps.googleusercontent.com`
- Google Cloud project number: `79069845555`
- Redirect URI yang wajib terdaftar:
  `https://flbiltsyobllkxydyufq.supabase.co/auth/v1/callback`

Tidak ada kode aplikasi yang mengatur teks tersebut, jadi **project ref tidak perlu
dan tidak bisa diganti**. Yang diperbaiki adalah branding OAuth-nya.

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

### Status: meta tag sudah live ✅

Token `qhu2nLCcvz68RFvbA9U-OwUsFnEQepvmMORkiM7ewBo` sudah ditanam di
`src/app/layout.tsx` (`metadata.verification.google`) dan sudah ter-deploy ke
produksi. Terverifikasi live di <https://matchpoin.web.id>:

```html
<meta name="google-site-verification" content="qhu2nLCcvz68RFvbA9U-OwUsFnEQepvmMORkiM7ewBo"/>
```

Karena itu gunakan metode **HTML tag** (bukan DNS TXT):

1. Buka <https://search.google.com/search-console>
2. **Add property** → **URL prefix** → `https://matchpoin.web.id`
3. Pilih metode **HTML tag** → Google akan mendeteksi meta tag di atas otomatis
4. Klik **Verify**

> Catatan: properti bertipe **Domain** hanya bisa diverifikasi lewat DNS TXT.
> Kalau Google menolak URL prefix untuk *authorized domain*, tambahkan TXT
> `google-site-verification=qhu2nLCcvz68RFvbA9U-OwUsFnEQepvmMORkiM7ewBo`
> di panel DNS (nameserver `*.semutssh.com`), lalu verifikasi properti Domain.

Cek TXT yang sudah ada:

```powershell
Resolve-DnsName -Name matchpoin.web.id -Type TXT
```

## Langkah 2 — Isi Branding di Google Cloud Console

<https://console.cloud.google.com/auth/overview?project=79069845555>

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

## Langkah 4 — Publish (paling sering terlewat)

**Google Auth Platform → Audience → Publish app**

Selama status masih **Testing**, Google sering tetap menampilkan domain mentah dan
hanya test user yang bisa login. Setelah **In production**, branding langsung tampil.

## Langkah 5 — Cek OAuth Client

**Google Auth Platform → Clients** → buka client `79069845555-alnoj7bv9p2qljtrp1mebsfdsvarve78`.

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
