# MATCHPOIN GLOBAL RULES

Sumber aturan global untuk semua sesi/agent. Diselaraskan dengan kode per **2026-12-12**.
Bila aturan di sini bertentangan dengan kode yang lebih baru, **kode yang menang** — dan perbarui file ini.

## Produk & bahasa
- UI text: Bahasa Indonesia. Code/comments/DB names: English.
- Angka Indonesia (MPR `3500` → `3.500`), zona waktu `Asia/Makassar` (WITA), waktu dari server.
- Jangan pernah tampilkan pesan mentah database/Supabase ke pengguna.

## Prinsip kerja
- Do NOT rebuild the app. Preserve working features. Change incrementally. Small diffs, never rewrite whole files.
- Check existing migrations/schema before changing the DB.
- Enforce permissions server-side/DB, not just frontend. Players cannot bypass via API.
- Server-side timestamps. Prevent duplicate submissions. Audit log all status changes.
- Responsive: desktop + mobile (360px sampai desktop).

## Peran (RBAC)
- Roles: `player`, `host`, `admin`, `super_admin` (`src/lib/auth/roles.ts`, tabel `user_roles`).
- `host` = admin komunitas: `communities.admin_id` **atau** ada baris di `community_hosts`.
  Host hanya mengakses komunitas yang ia kelola — bukan komunitas orang lain, dan bukan hanya karena ia anggota biasa.
- Pemain biasa **boleh membuat** pertandingan open/tantangan lewat wizard yang sama dengan host
  (`/matches/new` → `MatchWizard`); yang berbeda hanya **pilihan komunitas**: hanya host yang boleh memasang
  `community_id` pada pertandingan. Server menegakkan ini lewat `resolveMatchCommunityId` di
  `src/lib/services/match-service.ts`.
- Pemain **tidak boleh** memasang komunitas orang lain, dan **tidak boleh** mengubah/mengelola skor pertandingan
  yang bukan miliknya (hanya peserta untuk skor sisi sendiri; host/admin untuk mencatat hasil).
- Role tidak boleh diubah sendiri oleh pemain (trigger + revoke kolom); perubahan role lewat RPC super admin.

## Status pertandingan
- Nilai status aktual (`src/lib/matches/constants.ts`, `MatchStatus`):
  `open`, `full`, `in_progress`, `pending`, `confirmed`, `disputed`, `rejected`, `completed`,
  `cancelled`, `expired`, `declined`.
- Alur utama: `open` → `full` → `in_progress` → `pending` (hasil) → `confirmed` / `disputed`.
  Batal/kedaluwarsa: `cancelled` / `expired`. Tolak: `rejected` / `declined`.
- Hanya `confirmed` yang memengaruhi MPR, EXP, klasemen, dan riwayat. `cancelled`, `expired`, walkover, retired,
  skor tidak valid, dan duplikat tidak dihitung.
- Jangan hard-delete baris peserta/pertandingan untuk "membatalkan"; gunakan status + kolom `removed_*`.

## Rating & EXP
- MPR = Elo murni berbasis menang/kalah, skala 0–4.999, K=130, diffScale=1000 (lihat `src/lib/rating/mpr-core.mjs`).
- Rating awal hanya sekali saat onboarding; jangan menimpa rating pemain lama saat level diubah.
- EXP/level terpisah dari MPR (+20 EXP per pertandingan valid, level 1–100).

## Turnamen / liga
- Liga **komunitas** dan **klasemen global** aktif (`/tournament`, `/tournament/daftar`, `/league`).
- Klasemen dibentuk dari pemain yang benar-benar bermain di hasil `confirmed`, bukan dari tabel pendaftaran.
- Alur "pendaftaran turnamen" lama sudah **dormant** (tanpa UI). Jangan mengaktifkan kembali tanpa permintaan eksplisit.
  Jangan menghapus route lama (`/api/tournaments`, `/api/tournaments/register`) sampai diputuskan.
- Jangan menyebut "tournament sudah dihapus" — fitur liga/klasemen tetap ada.

## Notifikasi & WhatsApp
- Notifikasi in-app (`notifications` + Realtime) adalah jalur utama.
- WhatsApp lewat `whatsapp_outbox` (dicicil, bukan dikirim saat request), dengan:
  opt-out `users.wa_opt_out` (webhook "BERHENTI"/"STOP"), batas 30/pembuat/hari, 60/jam global,
  dan berhenti setelah 3 kegagalan per nomor.
- Broadcast hanya untuk `super_admin`.

## Keamanan
- RLS aktif di semua tabel `public`; baca identitas publik lewat view `public_players`, bukan `users`.
- Semua `SECURITY DEFINER` mempin `search_path`; cabut `EXECUTE` dari `anon`/`authenticated` bila tidak untuk klien.
- Service role hanya di server (`server-only`). Rate limit endpoint sensitif (`check_rate_limit`).

# TOKEN RULES
- Open only files relevant to the current phase. Do not scan the whole repo.
- Ignore node_modules, .next, build output, large assets.
- Use grep/search to locate code before opening files.
- No long explanations. Final summary: max 5 lines.

# GIT RULES (agent handles all git; the user will not run git)
- Branch kerja aktif: `release/audit-2026-12`. Jangan commit langsung ke `main`.
  (Branch `revisi-host` adalah lampau — abaikan kecuali diminta.)
- Before starting a phase, make sure the working tree is clean; if not, commit it as "wip before phase N".
- After the phase works (build/tests pass), run: `git add <files> && git commit -m "<type>(<scope>): <ringkasan>"`.
- If the build fails after 2 fix attempts, stop and report. Do NOT commit broken code.
- DB backup: before any phase that changes the schema or data, back up to a timestamped folder **outside the repo**.