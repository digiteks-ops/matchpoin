# PROMPT LENGKAP — Bangun Web App Matchmaking & Rating Pemain (pola MATCHPOIN)

> **Cara pakai:** tempel seluruh isi file ini sebagai prompt awal di sesi/agent coding baru.
> Ganti bagian `[DOMAIN]`, `[KOTA]`, dan `[BRAND]` bila memakai cabang olahraga atau wilayah lain.
> Dokumen ini adalah spesifikasi kerja, bukan sekadar ide. Ikuti urutannya.

---

## 0. Peran dan misi

Kamu adalah senior full-stack engineer yang membangun aplikasi web produksi, bukan prototipe.
Misi: membangun platform **matchmaking + rating pemain** untuk olahraga raket di satu kota
(`[DOMAIN]` — contoh: tenis, `[KOTA]` — contoh: Makassar), dengan:

- rating berbasis hasil (Elo), bukan penilaian subjektif;
- host komunitas yang boleh membuat pertandingan, pemain hanya bergabung;
- verifikasi hasil dua sisi (two-sided confirmation) sebelum rating berubah;
- notifikasi WhatsApp yang aman (opt-out, antrean, batas kirim);
- panel admin/super admin yang lengkap;
- keamanan ditegakkan di database (RLS) dan server, bukan di UI.

Kamu bekerja dalam fase. Setiap fase harus **lulus gerbang kualitas** sebelum lanjut:
`lint` → `typecheck` → `unit test` → `build`. Jangan pernah commit kode yang gagal build.

---

## 1. Aturan operasi yang tidak boleh dilanggar

### 1.1 Bahasa dan penamaan

- **Teks UI: Bahasa Indonesia.** Semua label, tombol, pesan error, empty state, email, dan pesan WhatsApp.
  Tidak boleh ada pesan mentah dari database/Supabase yang tampil ke pengguna.
- **Kode, komentar, nama tabel/kolom/fungsi: Bahasa Inggris.**
- Format angka Indonesia: MPR `3500` ditampilkan `3.500`. Tanggal/zona waktu: `Asia/Makassar` (WITA), dihitung di server.
- Tidak ada istilah teknis di UI ("RLS", "outbox", "service role" tidak boleh muncul).

### 1.2 Incremental, jangan rebuild

- Jangan pernah menulis ulang aplikasi dari nol di tengah jalan.
- Sebelum mengubah DB, baca migrasi yang sudah ada. Cek dulu, baru ubah.
- Pertahankan fitur yang sudah bekerja. Ubah dengan diff kecil.
- Satu perubahan = satu tujuan. Jangan campur refactor dengan fitur.

### 1.3 Keamanan ditegakkan di server/DB

- Semua izin diperiksa di **server** (route handler / server action) dan di **database** (RLS + RPC).
  UI hanya cermin. Pemain tidak boleh bisa bypass lewat panggilan API langsung.
- **Jangan pernah percaya `user_id`/`role` dari body request.** Ambil identitas dari sesi.
- Halaman admin wajib punya guard server-side + proteksi middleware.
- Pemain **tidak boleh** mengubah `role` dirinya sendiri (trigger + revoke kolom).
- Semua `SECURITY DEFINER` harus `SET search_path = public, pg_temp` dan `REVOKE EXECUTE ... FROM anon, authenticated`
  kecuali memang dipanggil klien (dan kalau begitu, lakukan cek identitas di dalam fungsi).
- Record milik orang lain tidak boleh terbaca lewat anon key. RLS aktif di **semua** tabel public.
- Rate limit endpoint sensitif (join, kirim pesan, kirim WhatsApp, login attempt).

### 1.4 Integritas data

- Waktu selalu dari server (`now()`), bukan dari klien.
- Cegah submit ganda: indeks unik + status guard.
- Setiap perubahan status penting dicatat di `audit_logs` / tabel audit terkait.
- Rating hanya berubah **sekali** per pertandingan yang **valid dan terkonfirmasi**.
- Operasi yang bisa balapan (join slot, approve kuota, klaim outbox) memakai row lock (`FOR UPDATE SKIP LOCKED`)
  atau RPC atomik — bukan read-then-write di aplikasi.

### 1.5 Git dan backup

- Kerjakan di branch fitur (pada repo ini: `release/audit-2026-12`). Jangan commit langsung ke `main`.
- Sebelum fase yang mengubah skema/data: buat backup bertimestamp ke folder **di luar repo**
  (`MATCHPOIN_BACKUP_DIR`, mis. `C:\matchpoin-backups`), bukan ke folder `backups/` di dalam repo.
- Commit message: `type(scope): ringkasan` (contoh: `feat(matches): let players create open matches`).
- Jangan commit file `.env*`, kredensial, atau build output.

### 1.6 Disiplin konteks (untuk agent)

- Baca file yang relevan saja. Jangan scan seluruh repo.
- Cari dengan grep/glob dulu, baru buka file.
- Abaikan `node_modules`, `.next`, build output, asset besar.
- Ringkas hasil akhir maksimal 5 baris per fase (detail panjang masuk ke `docs/`).

---

## 2. Ringkasan produk

`[BRAND]` adalah platform untuk pemain `[DOMAIN]` di `[KOTA]`:

1. Pemain mendaftar, memilih level awal, mendapat rating MPR.
2. Pemain bisa **bergabung** ke pertandingan, dan juga **membuat** pertandingan open/tantangan (lihat §3).
3. Host (admin komunitas) membuat pertandingan dengan komunitas: tanggal, lapangan, slot, rentang rating, gender, format.
4. Pertandingan selesai → kedua sisi mengisi skor → terkonfirmasi → rating & EXP berubah.
5. Komunitas mengelola anggota, host, logo, liga internal, dan referral.
6. Notifikasi in-app + WhatsApp (undangan, permintaan join, hasil, broadcast admin).
7. Super admin memantau seluruh platform: user, komunitas, pertandingan, sengketa, simulasi rating, WhatsApp.

Bukan scope awal: pembayaran, multi-kota self-serve, aplikasi mobile native (cukup PWA).

---

## 3. Persona dan peran

| Peran | Boleh |
| --- | --- |
| **player** | Melihat & bergabung pertandingan, **membuat pertandingan open/tantangan (tanpa komunitas)**, mengisi hasil sisi sendiri, profil, chat, notifikasi |
| **host** | Semua hak player + membuat/mengelola pertandingan **untuk komunitas yang ia kelola** + memasang `community_id` + mencatat hasil |
| **admin** | Semua hak host + kelola user/komunitas/pertandingan platform + lihat dashboard |
| **super_admin** | Semua hak admin + ubah role, hapus user, broadcast WhatsApp, simulasi rating, audit |

**Aturan pembuatan pertandingan (final — ikuti, jangan diasumsikan):**

- **Semua role boleh membuat pertandingan** lewat **satu wizard** yang sama (`MatchWizard`).
- Yang membedakan hanya **pilihan komunitas**: hanya **host** yang boleh memasang `community_id`,
  dan hanya untuk komunitas yang ia kelola sendiri. Pemain biasa membuat tanpa komunitas.
- Host valid bila `communities.admin_id = user` **ATAU** ada baris di `community_hosts` untuk user itu.
  Anggota biasa komunitas **tidak** dianggap host.

Aturan keras lain:

- Pemain **tidak bisa** mengirim/mengelola skor pertandingan milik orang lain (hanya sisi sendiri sebagai peserta).
- Super admin terakhir tidak boleh dicabut (proteksi di RPC).
- Akun platform (`matchpoint.id`/akun sistem) **disembunyikan** dari daftar anggota, klasemen, dan broadcast.

---

## 4. Stack dan versi

- **Next.js 14** (App Router) + **TypeScript** + **Tailwind CSS 3**
- **Supabase**: Auth (email/password + Google OAuth), Postgres, Storage, Realtime
- **Vercel**: hosting, cron, region `sin1`
- UI kit: `lucide-react` (ikon), Radix primitives, `class-variance-authority`, `clsx`, `tailwind-merge`
- Utilitas: `date-fns`, `qrcode`
- Test: **`node:test`** (unit, offline) + **Playwright** (e2e)
- Node **22.x**
- WhatsApp: gateway eksternal (GOWA / Fonnte / Wablas) — pilih satu, bungkus di adapter

Aturan dependensi: jangan tambah library baru tanpa alasan kuat. Utamakan modul murni + `fetch` biasa.

---

## 5. Struktur repo dan pola layering

Struktur yang harus diikuti:

```
src/
  app/
    (auth)/login|register|forgot-password|reset-password
    (protected)/dashboard|player|profile|jadi-host
    matches/ players/ leaderboard/ notifications/ chat/
    host/            # hub host: buat match, catat hasil, mexicano
    admin/           # dashboard + settings + communities + whatsapp + sengketa
    api/             # route handlers, dikelompokkan per domain
  components/
    ui/              # primitif: button, card, input, label, textarea, badge
    layout/ matches/ players/ profile/ admin/ chat/ notifications/ ...
  lib/
    auth/            # guards, roles, protected-routes, cron auth
    supabase/        # client, server, admin, *-service.ts
    services/        # logic server: match, rating, chat, host, invite
    matches/ rating/ community/ tournaments/ notifications/ players/
      <domain>-core.mjs        # LOGIKA MURNI, tanpa I/O
      <domain>-core.d.mts      # tipe TypeScript untuk modul .mjs
    constants/ utils/ errors.ts site-config.ts
supabase/migrations/   # NNNNN_nama.sql, idempoten, berurutan
scripts/unit/          # *.test.mjs (node:test)
```

### 5.1 Pola penting: `*-core.mjs` + `.d.mts`

Logika bisnis yang bisa diuji tanpa jaringan **wajib** dipisah ke modul `.mjs` murni, dengan file `.d.mts`
sebagai tipe TypeScript-nya. Ini yang membuat test unit cepat dan murah.

Contoh nama modul: `mpr-core.mjs`, `exp-level-core.mjs`, `host-match-core.mjs`, `mexicano-core.mjs`,
`lineup-core.mjs`, `broadcast-core.mjs`, `protected-routes.mjs`.

Aturan:

- `.mjs` tidak boleh `import` Supabase, `next/*`, atau apa pun yang butuh server/DB.
- Semua konstanta domain (batas, label, enum) tinggal di modul core supaya satu sumber kebenaran.
- `services/*.ts` mengimpor core, lalu menambahkan I/O (Supabase, WhatsApp, storage).

### 5.2 Lapisan service

- `src/lib/supabase/*-service.ts` → query/read model (memakai client server atau admin client).
- `src/lib/services/*.ts` → workflow (validasi + RPC + notifikasi + audit).
- Route handler `/api/*` → tipis: guard → parse input → panggil service → kembalikan JSON berformat
  `{ success, message?, ...data }` dengan pesan Indonesia.

---

## 6. Model domain (Supabase Postgres)

Semua tabel di schema `public`, RLS aktif. Bentuk inti (adaptasi bila perlu, tapi jangan hilangkan konsepnya):

### 6.1 Identitas

| Tabel | Kolom kunci |
| --- | --- |
| `users` | `id uuid` (= `auth.users.id`), `full_name`, `email`, `phone`, `avatar_url`, `wa_opt_out bool default false`, `self_assessed_level`, `created_at` |
| `profiles` | `user_id`, data privat (alamat, tanggal lahir, preferensi) |
| `player_ratings` | `user_id` PK, `current_rating int`, `rating_algorithm_version int`, `updated_at` |
| `rating_history` | `user_id`, `match_id`, `rating_before`, `rating_after`, `delta`, `algorithm_version`, `engine_config jsonb`, `created_at` |
| `player_exp` | `user_id` PK, `total_exp int` |
| `public_players` | **VIEW** publik: `user_id/display_name/avatar_url/current_rating/total_exp/last_seen` — jangan pernah ekspos `users` langsung ke anon |
| `user_roles` | `user_id`, `role` (RBAC, terpisah dari `users`) |
| `role_audit_logs` | setiap assign/revoke role |

### 6.2 Pertandingan

| Tabel | Kolom kunci |
| --- | --- |
| `matches` | `id`, `organizer_id` (host), `community_id`, `title`, `match_date`, `start_time`, `end_time`, `province`, `city_name`, `court_name`, `match_type` (private/open), `match_format` (standard/mexicano), `is_private`, `status`, `current_players`, `max_players`, `min_rating`, `max_rating`, `gender`, `category`, `series_id`, `created_at` |
| `match_participants` | `match_id`, `user_id`, `team`, `status` (pending/accepted/confirmed/cancelled/rejected), `joined_at`, `left_at`, `removed_by`, `removed_at` — indeks unik `(match_id, user_id)` |
| `match_results` | `match_id`, `status` (pending/confirmed/disputed/under_review), skor, `submitted_by`, `confirmed_at` — unik per `match_id` |
| `match_exp_awards` | penanda EXP sudah diberikan (idempoten) |
| `match_invitations` | undangan host ke pemain target |
| `match_series` | pengulangan (mis. 4 pertemuan mingguan) |
| `disputes`, `match_cancellation_requests`, `match_wo_reports` | sengketa, batal, walkover |

**Status pertandingan (state machine):**

```
open ──join terisi──▶ full ──mulai──▶ in_progress ──hasil dikirim──▶ pending
  │                     │                                              │
  ├──batal──────────────┴──────────▶ cancelled                         ├──konfirmasi 2 sisi──▶ confirmed
  └──kedaluwarsa────────▶ expired                                       └──sengketa──▶ disputed
```

Nilai status lengkap di tipe: `open`, `full`, `in_progress`, `pending`, `confirmed`, `disputed`,
`rejected`, `completed`, `cancelled`, `expired`, `declined`.
Hanya `confirmed` yang memengaruhi rating, EXP, klasemen, dan riwayat. `cancelled`, `expired`,
walkover, retired, dan skor tidak valid **tidak** dihitung.

### 6.3 Komunitas dan liga

| Tabel | Kolom kunci |
| --- | --- |
| `communities` | `id`, `name`, `slug`, `admin_id`, `logo_path`, `city`, `created_at` |
| `community_members` | `community_id`, `user_id`, `status` (pending/approved/rejected), `joined_at` |
| `community_hosts` | `community_id`, `user_id` — host tambahan |
| `community_host_requests` | permohonan jadi host komunitas |
| `community_referrals` | kode referral komunitas + atribusi pendaftaran |
| `leagues` | `id`, `community_id`, `category`, `season`, `status` |
| `league_standings` | posisi, MPR, main, menang-kalah, selisih game |
| `league_participants`, `league_pairings` | peserta & pasangan tetap |

### 6.4 Komunikasi

| Tabel | Kolom kunci |
| --- | --- |
| `notifications` | `user_id`, `type`, `title`, `body`, `read_at`, `related_type`, `related_id` (realtime) |
| `conversations`, `messages` | chat 1-1 & chat pertandingan; RLS via `is_conversation_member()` |
| `whatsapp_outbox` | `user_id`, `created_by`, `type`, `body`, `status` (queued/sending/sent/failed), `attempts`, `last_error`, `related_type`, `related_id`, `created_at`, `claimed_at`, `sent_at` |
| `whatsapp_opt_out` | tercermin di `users.wa_opt_out` |

### 6.5 Operasional

`audit_logs`, `app_errors`, `analytics_events`, `feedback`, `rate_limits`, `cities`, `host_applications`,
`file_metadata`, `schema_migrations`, `migration_markers`.

### 6.6 Enum / status yang dipakai aplikasi

- `invitation_status` (enum Postgres)
- `result_status` (enum: `pending`, `confirmed`, `disputed`, `under_review`)
- `MatchCategory`: `mens_singles`, `womens_singles`, `mens_doubles`, `womens_doubles`, `mixed_doubles`
- `MatchType`: `private` | `open`
- `MatchKind`: `single` | `double` (host)
- `MatchGender`: `male` | `female` | `mixed` | `any`
- `HostRole`: `host_and_play` | `host_only`
- `AppRole`: `player` | `host` | `admin` | `super_admin`

### 6.7 RPC inti (SECURITY DEFINER, search_path dipin, execute di-revoke dari anon)

`join_match`, `leave_match`, `claim_whatsapp_outbox`, `check_rate_limit`, `get_user_roles`,
`assign_role`, `revoke_role`, `is_admin`, `has_role`, `is_community_host`, `is_match_member`,
`get_or_create_dm`, `get_or_create_match_chat`, `mark_conversation_read`, `confirm_match_result`,
`raise_match_dispute`, `resolve_match_dispute`, `apply_match_rating_change(s)`, `award_match_exp`,
`recompute_league_standings`, `expire_stale_matches`, `expire_stale_challenges`,
`auto_confirm_due_matches`, `admin_delete_user`, `log_status_change`.

---

## 7. Aturan bisnis per modul

### 7.1 Auth & onboarding

- Email/password + Google OAuth. Setelah daftar: trigger `handle_new_user` membuat `users` + `profiles` +
  `player_ratings` + `player_exp` + role `player` **dalam satu transaksi aman** (jangan sampai gagal separuh).
- Pilih level awal saat daftar → rating awal dari `MPR_INITIAL_RATINGS` (lihat §7.4). Rating awal **hanya sekali**.
- Verifikasi email, lupa/reset password. Semua pesan error dipetakan ke Indonesia.
- Middleware hanya me-refresh sesi untuk path yang memang bergantung sesi (proteksi + auth), bukan semua request
  (hindari satu round-trip jaringan di setiap navigasi publik).
- Redirect setelah login mempertahankan `redirectTo` dan `?ref=` (referral).

### 7.2 Profil & direktori pemain

- Edit profil (nama, foto, WhatsApp, kota, level) + opt-out WhatsApp.
- Upload avatar: kompres di klien (≤300 KB, WebP, 1280/512 px), batas file asli 10 MB, hapus file lama.
- Direktori player & leaderboard membaca **view `public_players`**, bukan `users`.
- Pagination server-side + filter kota/MPR. Nama panjang dipotong dengan tooltip.
- `last_seen` diperbarui throttled (jangan write setiap request).

### 7.3 Pertandingan

- Wizard pembuatan pertandingan (satu komponen untuk semua role; langkah komunitas hanya muncul untuk host) dengan langkah yang terkunci: komunitas → jenis → jadwal & lapangan →
  slot → privasi → rentang MPR → gender → pengulangan → peran host.
- Validasi server: jam selesai > jam mulai, jadwal di masa depan, `min_rating <= max_rating`,
  jumlah pemain sesuai jenis, kompetisi tidak bisa double-register.
- Join: pemain mengajukan slot → host approve/tolak. **`join_match` harus atomik** (row lock) agar dua
  pemain tidak mengambil slot yang sama. Permintaan pending menampilkan status yang benar.
- Host boleh menghapus peserta (baris tidak dihapus; set `cancelled` + `removed_by/at`) dan membuka kembali
  status `full → open`.
- Dua sisi mengisi hasil. Hasil hanya `confirmed` bila kedua sisi sepakat (atau auto-confirm setelah batas waktu).
  Sengketa → `disputed`, masuk antrean admin.
- Format Mexicano: rotasi ronde otomatis; partner lock harus diteruskan di **setiap** jalur rebuild jadwal.
- Semua perubahan status → `audit_logs`.

### 7.4 Rating MPR — spesifikasi tepat

Skala integer **0–4.999**. Elo murni berbasis menang/kalah:

```
E_A = 1 / (1 + 10 ^ ((R_B − R_A) / 1000))
ΔA  = round(130 × (S_A − E_A))
```

- `K = 130`, `diffScale = 1000`, laga seimbang → **pemenang +65, kalah −65**.
- Singles: Elo individual.
- Doubles: rata-rata MPR kedua tim dihitung **sebelum** laga → satu delta tim → delta yang sama ke kedua
  pemenang, delta negatif yang sama ke kedua yang kalah.
- Rating di-clamp ke `[0, 4999]`.
- Hanya hasil valid + terkonfirmasi. WO, retired, dibatalkan, skor invalid, duplikat → tidak dihitung.
- Simpan `algorithm_version` + `engine_config` di setiap baris `rating_history` (audit & reconstruksi).
- Rating awal per level: `novice 1500`, `beginner 2500`, `intermediate 3000`,
  `upper-intermediate 3500`, `advanced 4000`; default 1500.
- Kategori MPR: Novice 0–1.999, Beginner 2.000–2.999, Intermediate 3.000–3.499,
  Upper Intermediate 3.500–3.999, Advanced 4.000–4.999.
- Rating awal diberikan **sekali saja** (jangan menimpa rating pemain lama saat level diubah).

### 7.5 EXP & level (terpisah dari MPR)

- +20 EXP per pemain per pertandingan valid (termasuk host).
- Level 1–100, kurva: `EXP(L) = 50 × L × (L−1)`; Lv.100 = 495.000 EXP.
- EXP tidak memengaruhi rating maupun matchmaking.
- Pemberian EXP idempoten (tabel `match_exp_awards`).

### 7.6 Komunitas, host, dan liga

- Pemain mengajukan join komunitas → host approve/tolak.
- Host = `communities.admin_id` atau baris `community_hosts`.
- Logo komunitas diunggah ke Storage dengan policy pemilik path.
- Liga komunitas: pasangan tetap, tanpa rematch, klasemen dari hasil `confirmed`,
  urutan MPR turun → menang → selisih game → game dimenangkan → jumlah main → nama.
- Pemain di beberapa komunitas tidak boleh muncul ganda di klasemen.

### 7.7 Liga & klasemen global

- Liga komunitas dan klasemen global **aktif**. Alur "pendaftaran turnamen" lama sudah dormant (tanpa UI) —
  jangan aktifkan kembali tanpa permintaan eksplisit, dan jangan menghapus route lamanya.
- Klasemen dibentuk dari pemain yang **benar-benar bermain** di hasil `confirmed`, bukan dari tabel pendaftaran.
- Kategori gender harus benar (`mens_singles`, `womens_doubles`, dst.).
- Klasemen kosong harus menjadi **empty state**, bukan error.
- Cache singkat boleh, tapi verifikasi query dulu sebelum menambah cache.

### 7.8 Chat

- Chat 1-1 dan chat pertandingan. RLS tidak boleh rekursif (pakai helper `is_conversation_member()`).
- Realtime untuk pesan baru; polling hanya saat realtime terputus.
- Tandai sudah dibaca, pencarian pesan, batas panjang pesan, cegah kirim ke non-anggota.

### 7.9 Notifikasi dan pipeline WhatsApp

Lapisan:

1. **Notifikasi in-app** (`notifications` + Supabase Realtime) untuk undangan, join, hasil, hasil terkonfirmasi.
2. **WhatsApp outbox** (`whatsapp_outbox`), diproses bertahap, bukan dikirim saat request.

Aturan outbox:

- Antrekan baris `queued`; `processOutbox` mengambil batch kecil (≤5) dengan jeda acak **3–8 detik**, maksimum
  3 percobaan, lalu tandai `failed`.
- Klaim baris secara atomik (`FOR UPDATE SKIP LOCKED`) agar cron dan UI tidak dobel kirim.
- Batas: **30 pesan/pembuat/24 jam**, **60 pesan/jam global**, nomor dengan **3 kegagalan** berhenti dikirimi.
- **Opt-out wajib**: perintah "BERHENTI"/"STOP" di webhook → `wa_opt_out = true`. Pesan opt-out tidak pernah masuk antrean.
- Tanpa nomor / nomor tidak valid → lewati, catat alasannya.
- Gateway nonaktif → **jangan** antrekan baris yang menggantung; fallback ke tautan `wa.me` manual.
- Broadcast super admin ke semua user/komunitas terpilih + rentang MPR opsional:
  - tidak kena batas 30/pembuat/hari (memang kampanye), tapi tetap 60/jam global;
  - dirender per penerima (`{nama}`, `{komunitas}`, `{situs}`);
  - footer "Balas BERHENTI" otomatis;
  - dashboard menampilkan sisa kuota, estimasi jam, dan alasan tiap penerima dilewati;
  - UI harus memicu drain antrean berulang (beberapa putaran), sisanya lewat cron/tombol proses.
- Cron harian sebagai jaring pengaman, bukan pengantar utama.

### 7.10 Referral

- Kode referral per komunitas/host; tautan share laga membawa `?ref=`.
- Login/register meneruskan `ref` hingga pendaftaran selesai; atribusi tercatat sekali.
- Validasi kode format & pemilik.

### 7.11 Admin & super admin

- Dashboard: jumlah user/komunitas/pertandingan/antrean, aktivitas terbaru, penggunaan storage.
- Kelola user (role, nonaktifkan, hapus dengan audit), komunitas (host, logo), pertandingan (hasil, sengketa),
  permohonan host, permohonan join.
- Sengketa: tinjau bukti foto, putuskan hasil, rating dihitung ulang **sekali**.
- Simulasi rating: tool menghitung dampak Elo tanpa menulis DB.
- Broadcast WhatsApp (super admin).

### 7.12 Cron

`/api/cron/*` dengan otorisasi secret, `maxDuration` sesuai worker:

- `auto-confirm` pertandingan yang menunggu konfirmasi,
- `expire-challenges` & `expire-stale-matches` (status `expired`, bukan dihapus),
- `whatsapp-outbox` jaring pengaman.

---

## 8. Matriks RBAC (uji ini)

| Aksi | player | host | admin | super_admin |
| --- | :-: | :-: | :-: | :-: |
| Join / leave match | ✅ | ✅ | ✅ | ✅ |
| Buat pertandingan (open/tantangan) | ✅ | ✅ | ✅ | ✅ |
| Pasang komunitas pada match | ❌ | ✅ (komunitas sendiri) | ✅ | ✅ |
| Approve permintaan join | ❌ | ✅ (miliknya) | ✅ | ✅ |
| Isi skor | ✅ (peserta saja) | ✅ (miliknya) | ✅ | ✅ |
| Catat hasil oleh host/admin | ❌ | ✅ | ✅ | ✅ |
| Assign/revoke role | ❌ | ❌ | ❌ | ✅ |
| Hapus user | ❌ | ❌ | ❌ | ✅ |
| Broadcast WhatsApp | ❌ | ❌ | ❌ | ✅ |
| Lihat dashboard admin | ❌ | ❌ | ✅ | ✅ |

Gerbang di server: `requirePageRole` (redirect) / `requireApiRole` (401/403 JSON). Jangan pernah hanya menyembunyikan tombol.

---

## 9. Keamanan & hardening — checklist konkret

- [ ] RLS aktif di semua tabel `public`; **tidak ada** policy yang memakai `auth.uid()` telanjang tanpa index/optimasi.
- [ ] View publik (`public_players`) hanya mengekspos data aman; akun sistem & akun privat disembunyikan.
- [ ] Semua fungsi `SECURITY DEFINER` mempin `search_path` dan mencabut `EXECUTE` dari `anon`/`authenticated`
      bila tidak dimaksudkan untuk klien.
- [ ] Fungsi yang dipanggil klien punya cek identitas internal (mis. pemanggil = peserta, atau `has_role('admin')`).
- [ ] Rekursi RLS chat dihindari lewat fungsi helper `SECURITY DEFINER` yang aman.
- [ ] Storage: policy pemilik path (`avatars/<user_id>/...`), MIME & ukuran divalidasi.
- [ ] Tidak ada kebocoran pesan internal: `logError` menyimpan detail, UI hanya pesan Indonesia generik.
- [ ] Rate limit untuk join, chat, WhatsApp, login, upload.
- [ ] Service role **hanya** di server (`server-only`), tidak pernah di bundle klien.
- [ ] Input divalidasi di server (tipe, panjang, enum, rentang) sebelum ke DB.
- [ ] Audit log tidak bisa dihapus/diubah pemain.
- [ ] Jalankan audit: drift migrasi, audit policy RLS, tes RLS statis.

---

## 10. Design system dan UX

- **Token warna** di `tailwind.config.ts` (jangan hardcode hex di komponen):

  ```ts
  ink: "#0B1F44"       // teks utama / navy
  court: "#EFF2ED"     // background lapangan
  paper: "#FFFFFF"     // kartu
  ball: "#A6FF00"      // aksen (tennis green)
  line: "rgba(11,31,68,0.12)"
  win: "#0E7C4A"; win-tint: "#E7F6EE"
  warn: "#B45309"; danger: "#B42318"
  ```

- Tipografi: `sans` Inter, `heading` Plus Jakarta Sans, `display` Barlow Condensed (angka skor/eyebrow).
- Kartu putih di atas `court`, border `line`, radius konsisten, shadow minimal.
- Mobile-first: target sentuh ≥44px, tidak ada scroll horizontal, tabel menyusut (`min-w` + truncate + tooltip).
- Status selalu punya **teks + warna**, bukan warna saja.
- Copy Indonesia ringkas, sopan, tanpa jargon. Empty state menjelaskan langkah berikutnya.
- Form panjang = wizard bertahap dengan ringkasan sebelum submit.
- Loading skeleton untuk data server; tombol disabled + spinner saat submit; cegah double-submit.
- Semua halaman punya `loading.tsx`/skeleton dan `error.tsx` (pesan Indonesia, tombol coba lagi).
- Aksesibilitas: label terhubung input, fokus terlihat, kontras cukup, `aria-live` untuk notifikasi.

---

## 11. Testing dan quality gates

Gerbang wajib per fase (urut):

```bash
npm run lint
npm run typecheck          # tsc --noEmit
npm run test:unit          # node --test scripts/unit/*.test.mjs
npm run build
```

Tambahan untuk fase DB/keamanan:

```bash
npm run test:supabase-rls
npm run audit:rls
npm run audit:migrations
```

Aturan tes:

- Logika murni → unit test `.mjs` (cepat, tanpa jaringan). Setiap modul core baru **wajib** punya tes.
- Route/DB → tes integrasi yang mengunci bentuk query & guard (grep source bila perlu).
- Alur kritis (auth, join, submit hasil, approve) → Playwright.
- Bagian yang butuh kredensial live → tandai **MANUAL** dan tulis langkah verifikasinya di `docs/`.
- **Jangan menurunkan ambang tes untuk meloloskan kode.** Kalau tes gagal karena perilaku berubah, perbarui
  tes dengan sadar dan jelaskan alasannya.

---

## 12. Environment variables

```bash
# Supabase
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=          # server-only, jangan pernah ke klien
SUPABASE_DB_URL=                    # script migrasi/backup (server-only)
SUPABASE_STORAGE_AVATARS_BUCKET=avatars
NEXT_PUBLIC_SUPABASE_STORAGE_RESULTS_BUCKET=match-results

# App
NEXT_PUBLIC_SITE_URL=https://[domain]     # tanpa trailing slash
NEXT_PUBLIC_DEFAULT_TIMEZONE=Asia/Makassar
NEXT_PUBLIC_ADMIN_WHATSAPP_NUMBER=62...

# WhatsApp gateway (pilih satu)
GOWA_BASE_URL=
GOWA_USERNAME=
GOWA_PASSWORD=
GOWA_WEBHOOK_SECRET=

# Cron
CRON_SECRET=
```

Aturan: nilai rahasia hanya di `.env.local` / dashboard Vercel. `.env.example` memuat nama tanpa nilai nyata.
Domain publik dan handle sosial hanya di `site-config.ts` (satu sumber).

---

## 13. Migrasi dan deployment

- Migrasi bernomor: `NNNNN_deskripsi.sql`. **Idempoten** (`IF NOT EXISTS`, `CREATE OR REPLACE`) dan
  aman dijalankan ulang.
- Terapkan berurutan. Catat di tabel `schema_migrations`; sediakan `audit:migrations` untuk mendeteksi drift
  (aplikasi bisa lebih baru dari DB — ini pernah terjadi dan merusak konsistensi rating).
- Sebelum migrasi destruktif: backup bertimestamp + restore point.
- Seed: super admin (dari env, password di-hash Auth), kota, kategori, data demo opsional yang mudah dibersihkan.
- Deploy: Vercel (region `sin1`), env di dashboard, cron di `vercel.json`.
- Setelah deploy: cek `/api/health` (Supabase connected), cek route utama, cek cron terdaftar.
- Production berjalan dari branch rilis; `main` dijaga bersih.

---

## 14. Urutan pembangunan (fase)

Jangan lompat fase. Tiap fase harus hijau sebelum lanjut.

**Fase 0 — Fondasi**
Repo, Tailwind + token warna, UI primitif, `site-config`, `errors.ts`, Supabase client/server/admin,
middleware, script quality gate, `docs/FEATURES.md`.

**Fase 1 — Auth & identitas**
Register/login (email + Google), trigger pembuatan user, lupa password, guard halaman/API, RBAC
(`user_roles`, `get_user_roles`, `assign_role`/`revoke_role`), profil dasar, upload avatar.

**Fase 2 — Pertandingan & join**
Skema match/participants/results, list & detail, wizard buat match (sesuai model di §3), `join_match` atomik (RPC + lock),
approve/tolak, leave, notifikasi in-app, status state machine.

**Fase 3 — Hasil & rating**
Submit hasil dua sisi, konfirmasi, sengketa, `apply_match_rating_change` (MPR §7.4), `rating_history`,
EXP/level, riwayat & statistik pemain, tool simulasi.

**Fase 4 — Komunitas, host, liga, referral**
Komunitas + anggota + host tambahan, permohonan host, logo, liga komunitas, klasemen,
referral + atribusi.

**Fase 5 — Komunikasi**
Chat 1-1 & chat match (RLS aman, realtime), notifikasi terpusat, **WhatsApp outbox** + webhook opt-out +
cron, broadcast super admin.

**Fase 6 — Admin & operasional**
Dashboard admin, kelola user/komunitas/match, sengketa, permohonan, audit log, penggunaan storage.

**Fase 7 — Hardening & rilis**
Audit RLS, revoke RPC anon, rate limit, index hot path, `React.cache` untuk sesi/role, skeleton/error boundary,
PWA, SEO/OG, legal (privacy/terms), audit produksi, backup, deploy, verifikasi live.

---

## 15. Definisi selesai (per fase)

Sebuah fase **selesai** hanya jika:

1. `lint`, `typecheck`, `test:unit`, `build` hijau.
2. Fitur baru punya unit test (logika murni) dan/atau tes integrasi.
3. Semua izin diuji: minimal satu kasus "tidak boleh" per peran mengembalikan 401/403.
4. Tidak ada pesan DB mentah di UI.
5. Responsif dicek di mobile (360px) dan desktop.
6. Status perubahan tercatat di audit log.
7. Entri `docs/FEATURES.md` diperbarui (status PASS/MANUAL + catatan).
8. Commit bersih dengan pesan `type(scope): ...`.

---

## 16. Jebakan yang sudah terbukti — pelajari dan hindari

1. **`Number(null) === 0`.** Parsing rentang filter dari UI (string kosong/`null`) yang naif menjadi `0`
   akan menyaring **semua** data. Kosong harus berarti "tanpa batas", bukan angka nol.
2. **Drift migrasi.** Aplikasi lebih baru dari DB → rating diklaim v4 padahal DB v3. Selalu punya tabel
   pelacak migrasi + audit drift, dan jangan pernah menganggap "sudah dijalankan" tanpa bukti.
3. **RPC anon.** `SECURITY DEFINER` tanpa revoke = siapa pun bisa menulis rating orang lain.
4. **RLS rekursif di chat.** Policy yang saling merujuk tabel anggota menyebabkan infinite recursion; pakai fungsi helper.
5. **Middleware yang memeriksa sesi di semua path.** Menambah latensi jaringan ke halaman publik; batasi ke path sensitif.
6. **Fallback service role yang diam-diam salah.** Query ke `users` untuk nama admin gagal untuk anon → label jatuh ke
   "Pemain". Baca identitas dari view publik + fallback admin client secara eksplisit.
7. **Antrean tanpa penguras.** Pesan `queued` menumpuk bila tidak ada yang memanggil `processOutbox`. Pastikan UI
   memicu drain berulang dan cron sebagai jaring pengaman.
8. **Lupa menyembunyikan akun platform.** Akun sistem muncul di daftar anggota/klasemen/broadcast.
9. **Partner lock hilang saat rebuild jadwal.** Setiap jalur regenerasi (Mexicano/rotasi) harus meneruskan kunci pasangan.
10. **Read-then-write yang balapan.** Join slot dan approve kuota harus atomik di DB.
11. **Menghapus baris peserta.** Jangan hard-delete; set status + `removed_*` agar pemain bisa join lagi.
12. **Menganggap build lokal = production.** Verifikasi live (health, route, cron) setelah deploy.

---

## 17. Format laporan akhir agent (per fase)

Maksimal 5 baris, berisi:

1. Apa yang dikerjakan (1 baris).
2. Hasil gerbang kualitas (lint/typecheck/test/build + angka tes).
3. Status DB/migrasi (bila ada).
4. Risiko atau langkah manual yang tersisa.
5. Commit hash/branch.

Detail panjang (keputusan desain, query, alasan) ditulis ke `docs/PROGRESS.md`, bukan ke chat.

---

**Mulai dari Fase 0.** Sebelum menulis kode, tulis rencana singkat (maks 10 bullet) lalu langsung eksekusi.
Jangan menunggu persetujuan untuk keputusan yang bisa diambil dari spesifikasi ini; tanyakan hanya bila
spesifikasi benar-benar ambigu dan jawabannya mengubah arsitektur.