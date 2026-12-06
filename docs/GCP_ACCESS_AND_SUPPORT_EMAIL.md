# Akses Project Google Cloud & User Support Email

Lanjutan dari `docs/GOOGLE_OAUTH_BRANDING.md`.

## Masalah

Project Google Cloud (nomor `79069845555`) dimiliki akun
`digitalteknosolution@gmail.com`. Kolom **User support email** pada
Google Auth Platform → Branding **bukan kolom teks bebas**: ia berupa
*dropdown* yang hanya berisi email akun yang sudah menjadi **member project
ini**. Karena `matchpoin.id@gmail.com` belum menjadi member, ia tidak muncul
di daftar dan tidak bisa dipilih.

Jadi solusinya **bukan mengganti owner**, melainkan **menambahkan
`matchpoin.id@gmail.com` sebagai member project**. Setelah menjadi member,
emailnya otomatis muncul di dropdown support email.

## Keputusan: tambah sebagai Owner, jangan hapus akun lama

- Tambahkan `matchpoin.id@gmail.com` dengan role **Owner**.
- **Biarkan** `digitalteknosolution@gmail.com` tetap Owner untuk sementara.
  Menghapus akun lama sebelum yang baru terverifikasi bisa mengunci Anda
  keluar dari project.
- Setelah semua beres dan `matchpoin.id` sudah jadi support email, akun lama
  boleh diturunkan/dihapus.

> Catatan: untuk sekadar muncul di dropdown support email, role Editor pun
> cukup. Owner dipilih supaya `matchpoin.id` bisa mengelola IAM, billing, dan
> OAuth client ke depan.

## Langkah 1 — Undangan (dilakukan oleh akun lama)

Login sebagai `digitalteknosolution@gmail.com`:

1. <https://console.cloud.google.com/iam-admin/iam?project=79069845555>
2. **GRANT ACCESS**
3. New principal: `matchpoin.id@gmail.com`
4. Role: **Owner** (`roles/owner`)
5. Save

## Langkah 2 — Terima undangan (dilakukan oleh akun baru)

Email undangan sering tidak sampai. **Tidak perlu menunggu email.** Buka
langsung URL penerimaan berikut saat login sebagai `matchpoin.id@gmail.com`:

```
https://console.cloud.google.com/invitation?project=79069845555&account=matchpoin.id@gmail.com&memberEmail=matchpoin.id@gmail.com
```

Kalau browser login dengan beberapa akun sekaligus, tambahkan indeks akun:

```
https://console.cloud.google.com/invitation?project=79069845555&account=matchpoin.id@gmail.com&memberEmail=matchpoin.id@gmail.com&authuser=1
```

(ganti `authuser=1` dengan `0`, `2`, dst. sesuai posisi akun di daftar login)

Jika URL menolak karena project ID, ganti `79069845555` dengan **project ID**
(string, bukan angka). Project ID terlihat di
<https://console.cloud.google.com/welcome> saat login sebagai akun lama, atau
di dashboard project.

## Langkah 3 — Set support email

Masih login sebagai akun mana pun yang sudah jadi member:

1. <https://console.cloud.google.com/auth/branding?project=79069845555>
2. **User support email** → pilih `matchpoin.id@gmail.com` (sekarang muncul)
3. Isi branding lain sesuai `GOOGLE_OAUTH_BRANDING.md`
4. **Audience → Publish app**

## Jika undangan tetap gagal: jalur cadangan

Buat project Google Cloud **baru** langsung di bawah `matchpoin.id@gmail.com`,
lalu pindahkan OAuth client-nya:

1. Login `matchpoin.id@gmail.com` → <https://console.cloud.google.com> → New Project
2. Isi Branding (nama `MatchPoin`, logo, domain) + **Publish**
3. **Clients → Create OAuth client ID** (Web application) dengan redirect URI:
   `https://flbiltsyobllkxydyufq.supabase.co/auth/v1/callback`
4. Salin Client ID + Client Secret, lalu jalankan:

   ```powershell
   node scripts/google-oauth-client.mjs set <CLIENT_ID> <CLIENT_SECRET>
   ```

   Skrip ini menambal konfigurasi Supabase lewat Management API.
   Mengganti client ID **tidak** memutus sesi/akun pengguna yang sudah ada.
5. Uji login di incognito, lalu project lama boleh dihapus.

## Cek cepat konfigurasi Supabase

```powershell
node scripts/google-oauth-client.mjs show
```
