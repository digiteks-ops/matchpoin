# Handoff — Audit & Kesiapan Rilis MATCHPOIN v2

Ditulis: sesi audit sebelum rilis. Repo: `D:\idea-to-code\matchpoin-v1`, branch
`release/audit-2026-12` (berbasis `main` @ `a7a21bf`), remote
`https://github.com/digiteks-ops/matchpoin.git`.

**Status singkat: kode siap rilis secara teknis. Semua perubahan sudah di-commit di
branch `release/audit-2026-12` dan sudah di-push ke `origin`, tetapi BELUM di-deploy.**
Semua gerbang kualitas hijau. Sisa pekerjaan ada di bagian 6.

---

## 1. Yang sudah dikerjakan di sesi ini

### 1a. Perbaikan performa dev server (dari permintaan sebelumnya)
- `src/app/layout.tsx`: font pindah dari `next/font/google` ke `next/font/local`.
  Sebelumnya setiap compile dingin menunggu unduhan ke `fonts.googleapis.com` /
  `fonts.gstatic.com` (penyebab `GET / 200 in 22592ms`).
- Berkas font baru di `src/app/fonts/` (4 berkas woff2, ~100 KB):
  `plus-jakarta-sans-latin.woff2`, `barlow-condensed-{500,600,700}-latin.woff2`.
- `package.json`: `dev` sekarang `next dev --turbo`; webpack fallback di `dev:webpack`.

Hasil ukur: start 5.4s → 2.0s; request pertama `/` 22.6s → 5.2s; hangat 0.28s;
edit file → respons 1.49s → 0.28s.

### 1b. Audit & perbaikan test yang merah
Awalnya 6 test gagal. Semua **bukan regresi kode** — 5 sudah gagal di HEAD sebelum
perubahan apa pun (assertion usang terhadap refactor UI terdahulu; diverifikasi dengan
menjalankan suite yang sama di worktree bersih pada HEAD), 1 gagal karena rename API
yang sah. Keenamnya diperbaiki agar mengikuti perilaku saat ini tanpa melemahkan
maksud pengujiannya:

| Test | Penyebab | Perbaikan |
|---|---|---|
| `calibration-status` | Copy beranda berganti ke judul kartu baru | Assertion jadi `penilaian diri sendiri` + `Kalibrasi` + `3x` |
| `floating-chat` | Posisi FAB pindah ke kelas CSS `.fab-chat` | Assert `.fab-chat fixed right-4` + cek `bottom:` di `globals.css` |
| `match-detail-layout` (171) | Assertion bergantung line-ending CRLF | Normalisasi `\r\n` → `\n` saat baca file |
| `match-detail-layout` (172) | `rounded-2xl` → `rounded-xl`, warna kartu bertema | Regex pakai `rounded-\w+` dan `border-line bg-paper` |
| `whatsapp` (FAB admin) | Sama seperti floating-chat (`.fab-wa`) | Assert `.fab-wa` + `bottom:` di CSS |
| `registration-whatsapp-referral` | `referralSignupUrl` → `referralJoinUrl` | Assert fungsi baru |

Tambahan: indentation rusak di `community-member-manager.tsx:380` diperbaiki.

### 1c. Higiene repo
- `.gitignore`: tambah `.video-build/` (4.2 GB artefak ffmpeg) dan
  `public/matchpoin-promo-9x16.mp4` (11 MB, tidak direferensikan kode mana pun).
- `tsconfig.json` sempat tercemar oleh dev server sementara — sudah dikembalikan.

---

## 2. Hasil gerbang kualitas (semua dijalankan di sesi ini)

| Gerbang | Hasil |
|---|---|
| `npm run build` | **exit 0**, "Compiled successfully", 208 rute, tanpa error prerender |
| `npm run typecheck` | **exit 0** |
| `npm run lint` | **0 warning, 0 error** |
| `npm run test:unit` | **531/531 lulus** (sebelumnya 525/531) |

Verifikasi di browser sungguhan (Playwright + Chromium):
- `/players`, `/leaderboard`: badge `Lv. N` benar-benar ter-render (contoh `Lv. 2`, `Lv. 1`).
- Overflow horizontal mobile (375px) = **0px** di `/`, `/matches`, `/players`,
  `/communities`, `/leaderboard`.
- Tidak ada error console di semua halaman yang diuji.

Verifikasi terhadap DB live (Supabase project `flbiltsyobllkxydyufq`):
- Migrasi `00073_player_exp_level.sql` **sudah terpasang** (`player_exp`,
  `match_exp_awards`, `public_players.total_exp` semuanya 200 OK).
- Backfill benar: 191 hasil terkonfirmasi → 430 baris ledger → 41 pemain.
- Rekonsiliasi `player_exp.total_exp` vs `SUM(match_exp_awards.exp_amount)`:
  **0 selisih, 0 pemain tanpa total**.
- `award_match_exp` idempotent: dipanggil ulang untuk match yang sudah dihitung →
  204, ledger tetap 430 baris.
- Kurva EXP diuji menyeluruh 0–500.000 EXP: **0 pelanggaran batas level**.

Verifikasi rute baru:
- `/r/62773E6119` (kode asli) → 307 ke `/login?redirectTo=/r/...&ref=...`; halaman
  login meneruskan `ref` ke `/register?ref=62773E6119&redirectTo=/r/...`.
- `/r/BADCODE` dan `/r/AB` → 307 ke `/communities` (perilaku benar).
- Keenam `referral_code` di DB semuanya cocok pola `^[A-Z0-9]{4,16}$`, tanpa duplikat.
- `/matches/<id>?join=1` → 200; `autoJoin` tidak memicu loop redirect untuk tamu
  (guard `router.replace` hanya di dalam `useEffect` pasca-hidrasi).

---

## 3. Perubahan fitur yang ikut ter-audit (belum di-commit)

Rangkaian perubahan besar yang sudah ada di working tree, semuanya lolos gerbang:

- **Player EXP & Level** (baru): `supabase/migrations/00073_player_exp_level.sql`,
  `src/lib/players/exp-level-core.mjs`, `src/components/players/{exp-progress,level-badge}.tsx`,
  `scripts/test-exp-level.mjs`; `total_exp` dialirkan lewat `public_players` dan
  `match-service.ts` dengan fallback aman bila migrasi belum jalan.
- **Ubah kapasitas Open Match** (baru): `src/app/api/matches/[id]/capacity/route.ts` +
  `updateMatchCapacity()` di `match-service.ts` (khusus host, hanya saat `open`/`full`,
  tidak di bawah jumlah peserta aktif, maks 200).
- **Referral `/r/<kode>`** (baru): `src/app/r/[code]/page.tsx`; `referralJoinPath` /
  `referralJoinUrl`; `matchSharePath` kini menambah `?join=1`; atribusi referral
  mengutamakan komunitas milik pembagi tautan.
- **Slot dikunci setelah dibuat**: `addCommunityPlayersToMatch` tidak lagi memperluas
  `max_players` otomatis — sesuai test `phase2-community-add` yang diubah.
- Lain-lain: wizard Open Match selalu Mexicano, kartu Aksi mobile, paginasi anggota
  komunitas, `LEADERBOARD_PAGE_SIZE` 20 → 15, `<details>` di `/matches/mine`.

---

## 4. Yang TIDAK bisa saya cek (harus manual)

Ini yang paling penting untuk agent berikutnya. Jangan klaim bagian ini beres.

1. **Uji login sungguhan** (email/password, Google, Facebook) dan alur terautentikasi:
   buat laga, ajukan bergabung, setujui peserta, catat hasil, konfirmasi hasil,
   sengketa, kredit MPR, dan **pemberian EXP lewat trigger** setelah konfirmasi.
   Saya tidak punya kredensial uji dan tidak membuat akun di DB produksi.
   *Cara termurah:* buat 2 akun uji, mainkan 1 laga sampai `confirmed`, lalu cek
   `match_exp_awards` bertambah 2 baris dan `player_exp` naik 20 per pemain.
2. **Email transaksional**: verifikasi pendaftaran, reset password, tautan Resend.
   Tidak ada kotak masuk yang bisa saya periksa. Lihat `docs/SETUP-EMAIL-RESEND.md`.
3. **Kirim WhatsApp sungguhan** (gateway & nomor admin). Tidak saya kirim karena
   itu tindakan keluar (mengirim pesan ke pihak nyata).
4. **Otorisasi sisi host** untuk `PATCH /api/matches/[id]/capacity`: saya sudah baca
   `assertOrganizer` dan memastikan ia menolak non-host, tetapi belum menguji dengan
   sesi non-host sungguhan (hanya 401 tanpa sesi yang teruji).
5. **Cron Vercel** (`auto-confirm`, `expire-challenges`, `whatsapp-outbox`): jadwal di
   `vercel.json`, tidak bisa dijalankan lokal sebagai cron terjadwal.
6. **Performa produksi** (TTFB/INP nyata di Vercel region `sin1`), bukan dev server.
7. **Aksesibilitas menyeluruh** dan tampilan di Safari/iOS fisik — hanya Chromium
   desktop + viewport 375px yang saya uji.
8. **Dua migrasi bernomor sama**: `00072_fix_handle_new_user_signup.sql` dan
   `00072_fix_join_match_slots.sql`. Perlu dipastikan urutan terapkan di tooling
   migrasi tidak ambigu (keduanya tampak sudah ada di live, tapi penomoran sebaiknya
   dirapikan).

---

## 5. Sisa risiko / temuan audit yang belum diperbaiki

Urut dari paling penting. Saya **tidak** mengubahnya karena butuh keputusan produk.

1. **Auto-join lewat tautan share tanpa konfirmasi pengguna** (penting).
   `matchSharePath` menambahkan `?join=1`, dan `MatchDetailClient` langsung memanggil
   `POST /api/matches/[id]/join` untuk setiap pengunjung yang login dan belum menjadi
   peserta. Efeknya: siapa pun yang membuka tautan WhatsApp otomatis **mengajukan**
   bergabung ke laga. Ini disengaja menurut komentar kode, tetapi berarti membuka
   tautan = tindakan. Pertimbangkan tombol "Gabung" eksplisit, atau batasi auto-join
   hanya pada tautan referral `/r/`.
2. **`GET /r/<kode>` melakukan efek samping** (nit/desain). Halaman referral
   memanggil `requestJoinCommunity` saat dirender, sehingga prefetch tautan oleh
   browser/klien bisa membuat permintaan bergabung tanpa klik nyata. Pertimbangkan
   memindahkannya ke Server Action/POST.
3. **`resolveMatchShareReferralCode` mengutamakan komunitas milik pembagi tautan**
   (perilaku baru). Bila yang membagikan bukan host komunitas laga, atribusi referral
   berpindah ke komunitas si pembagi. Pastikan ini memang yang diinginkan bisnis.
4. **Fallback `total_exp` hanya sekali** (nit). Bila migrasi 00073 belum jalan *dan*
   `last_seen_at` juga tidak ada, rantai fallback tidak mencakup kombinasi itu.
   Saat ini tidak relevan karena 00073 sudah terpasang di live.
5. **`scripts/unit/match-detail-layout.test.mjs` bergantung pada line-ending** (nit).
   Sudah dinormalisasi di satu berkas; berkas test lain dengan `readFile` mentah
   berpotensi rapuh yang sama di mesin dengan `core.autocrlf=true` (config mesin ini
   memang `true`). Pertimbangkan helper `read()` bersama yang menormalkan `\r\n`.

---

## 6. Yang harus dilanjutkan (urutan yang disarankan)

Semua perubahan sudah di-commit di branch `release/audit-2026-12` dalam beberapa commit
logis (lihat `git log`) dan sudah di-push ke `origin/release/audit-2026-12`. Working tree
bersih dari artefak build.

1. **Tinjau lalu commit.** ✅ Selesai: fitur dan perbaikan audit dipecah per kelompok
   (perf dev, EXP, kapasitas laga, referral, komunitas, auth, UI, test, dokumentasi).
2. **Push.** ✅ Selesai: `release/audit-2026-12` sudah ada di `origin`. Buka PR ke `main`
   lewat tautan yang dicetak `git push`.
3. **Deploy** ke Vercel (`vercel --prod` atau lewat Git integration), lalu jalankan
   smoke test di URL produksi, bukan localhost.
4. **Konfirmasi migrasi** `00073` sudah diterapkan di project Supabase produksi
   (sudah terverifikasi ada di project `flbiltsyobllkxydyufq`).
5. **Lakukan uji manual bagian 4** sebelum mengumumkan rilis.

Catatan: jangan commit `.env`, `.env*.local`, `backups/`, atau `.video-build/`.