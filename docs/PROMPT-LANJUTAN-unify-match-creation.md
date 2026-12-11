# PROMPT LANJUTAN — Satukan alur buat pertandingan (/matches vs /host/matches/new)

> Salin seluruh isi file ini sebagai prompt awal di sesi/agent baru.
> Repo: `D:\idea-to-code\matchpoin-v1` (Next.js 14 App Router + Supabase, TypeScript, Node 20/22).
> Branch: `main`. Working tree **sudah kotor sejak sebelum sesi ini** — lihat bagian "Working tree" agar tidak bingung.
>
> **STATUS (2026-12-12): SELESAI.** `/matches/new` kini menjadi satu-satunya pintu
> **Buat Pertandingan** untuk host dan pemain. `/host/matches/new` dan
> `/host/matches/mexicano` hanya pengalihan; scheduler Mexicano mandiri dihapus.
> Ringkasan perubahan dan verifikasi ada di `docs/PROGRESS.md` bagian
> **Phase 5O**. Kalimat di bawah yang masih menggambarkan hub/Mexicano lama
> disimpan sebagai catatan sejarah.

---

## 1. Permintaan pengguna (verbatim, Bahasa Indonesia)

> cara buat pertandingan di /matches, sama kan alur nya dari /host/matches/new
> jadi tidak ada perbedaan antara host dan player biasa
> yang membedakan adalah, player biasa tidak bisa pilih komunitas jika bukan host
> host hanya bisa pilih komunitas / club nya sendiri. tidak bisa pilih komunitas orang lain, atau hanya menjadi anggota biasa di club/komunitas itu

Artinya:
1. Alur pembuatan pertandingan **harus identik** untuk host dan pemain biasa (satu wizard yang sama).
2. Yang membedakan hanya **pilihan komunitas**: pemain biasa tidak bisa memilih komunitas; host hanya bisa memilih komunitas yang **dia kelola sendiri** (bukan komunitas orang lain, bukan komunitas tempat dia hanya anggota biasa).

## 2. Keputusan yang SUDAH disetujui pengguna (jangan tanya lagi)

Lewat AskUserQuestion, pengguna memilih:

- **"Tantang jadi mode di wizard"** — mode Tantang (dari tombol Tantang di profil/leaderboard) dijadikan salah satu langkah di wizard, bukan form terpisah.
- **"Semua lewat wizard (Rekomendasi)"** — `/matches/new` memakai wizard yang sama dengan host untuk semua pembuatan pertandingan. Panel admin (susunan tim + skor) tetap khusus admin.

Jadi: satu komponen wizard dipakai semua role. Mode Tantang dan panel admin tetap ada sebagai bagian dari wizard.

## 3. Kondisi kode saat ini (hasil investigasi, sudah diverifikasi)

### Dua alur yang ada sekarang

**A. `/matches/new`** → [src/app/matches/new/page.tsx](src/app/matches/new/page.tsx) (97 baris) → [CreateMatchForm](src/components/matches/create-match-form.tsx) (1404 baris, satu Card panjang, bukan wizard).

- Mode: `createMode: "open" | "challenge"`. Tantang otomatis terpilih bila ada `?invite=<userId>`.
- Field: judul, level (RATING_TIER_OPTIONS), kategori Tunggal/Ganda, mode Tantang/Open Match, partner/opponent selects, openSlots (1 atau 3), minRating/maxRating, komunitas, wasit, link Reclub, catatan.
- Admin (`isAdmin`): mode dipaksa `challenge`, muncul panel "Susunan tim (Admin)" (Team A/B captain + partner) dan "Skor akhir (opsional)". Kirim `team1UserIds`/`team2UserIds`, lalu POST ke `/api/admin/matches/[id]/result` bila skor diisi.
- Komunitas dimuat **client-side** via supabase browser: `community_members` (approved) **DAN** `communities.admin_id` → jadi anggota biasa pun bisa memilih komunitas.
- POST ke `/api/matches/create`.

**B. `/host/matches/new`** → [page.tsx](src/app/host/matches/new/page.tsx) (165 baris, guard `requirePageHost`) → [HostMatchWizard](src/app/host/matches/new/HostMatchWizard.tsx) (953 baris, wizard 9 langkah).

- STEPS (urutan wajib, ada tes yang mengunci): `Komunitas` → `Jenis` → `Jadwal & Lapangan` → `Slot Pemain` → `Privasi` → `Rentang MPR` → `Gender` → `Pengulangan` → `Peran Host`.
- Komunitas dimuat **server-side** via `listHostCommunities(hostId)` di [community-service.ts:234](src/lib/supabase/community-service.ts#L234) — hanya `communities.admin_id = hostId` + `community_hosts.user_id = hostId`. **Ini sudah sesuai permintaan pengguna.**
- Field: communityId, matchKind (single/double/coaching—coaching "Segera Hadir" dan disabled), title (auto dari jenis + lapangan), matchDate/startTime/endTime, province/cityName (dropdown dari tabel `cities`), courtName (ketik manual), openSlots, matchFormat (standard/mexicano), isPrivate, minRating/maxRating, gender, repeatMode (none/days/weekly) + daysOfWeek + occurrences, hostRole (host_and_play/host_only), matchFinder ("Carikan Lawan").
- POST ke `/api/host/matches/create` (guard `requireApiRole("host")`).

### File pendukung penting

| File | Isi |
|---|---|
| [src/app/api/matches/create/route.ts](src/app/api/matches/create/route.ts) | Route pemain. Validasi kategori/wasit/roster. Tolak `matchKind === 'coaching'`. Panggil `createOpenMatch(user.id, payload)`. |
| [src/app/api/host/matches/create/route.ts](src/app/api/host/matches/create/route.ts) | Route host. `requireApiRole("host")`, `validateHostMatchOptions`, `buildMatchDates`, `categoryForHostMatch`, `sendMatchFinderInvitations`. |
| [src/lib/services/match-service.ts](src/lib/services/match-service.ts) | `createOpenMatch()` (baris ~509). Menangani roster, `openSlots`, `isPrivate`, repeat/series, `matchFinder`, notifikasi, dan metadata. |
| [src/lib/matches/host-match-core.mjs](src/lib/matches/host-match-core.mjs) | Modul murni: `MATCH_KINDS`, `validateHostMatchOptions`, `buildMatchDates`, `minOpenSlotsForKind`, `maxOpenSlotsForKind`, `defaultOpenSlotsForKind`, `pickMatchFinderCandidates`. |
| [src/lib/matches/constants.ts](src/lib/matches/constants.ts) | `CreateOpenMatchInput`, `MATCH_KIND_LABELS`, `MATCH_GENDER_LABELS`, `HOST_ROLE_LABELS`, `categoryForHostMatch`, `logicalPlayersForKind`. |
| [src/lib/mysql/match-roster-core.mjs](src/lib/mysql/match-roster-core.mjs) | `buildMatchRoster`, `buildExplicitTeamRoster` (admin), `buildHostOnlyRoster`. |
| [src/app/api/mysql/matches/create/route.ts](src/app/api/mysql/matches/create/route.ts) | Alias re-export route utama — tidak perlu diubah. |

### Titik masuk ke `/matches/new` yang harus tetap jalan

- [src/app/matches/page.tsx:127](src/app/matches/page.tsx#L127) dan `:215` — tombol Buat Pertandingan.
- [src/app/matches/mine/page.tsx:139](src/app/matches/mine/page.tsx#L139) dan `:159`.
- [src/app/admin/AdminDashboardClient.tsx:119](src/app/admin/AdminDashboardClient.tsx#L119) — admin.
- [src/app/players/[id]/page.tsx:165](src/app/players/[id]/page.tsx#L165) — `router.push('/matches/new?invite=<id>')` (tombol Tantang).
- [src/app/players/players-client.tsx:334](src/app/players/players-client.tsx#L334) — sama.
- [src/app/leaderboard/leaderboard-client.tsx:585](src/app/leaderboard/leaderboard-client.tsx#L585) — `href={/matches/new?invite=${p.userId}}`.
- `?category=<MatchCategory>` — sudah dibaca `/matches/new` (`initialCategory`), tapi saat ini **tidak ada** pemanggil yang memakainya. Pertahankan dukungannya.

## 4. Perubahan yang SUDAH dikerjakan di sesi ini (1 edit)

**[src/lib/services/match-service.ts](src/lib/services/match-service.ts) — `resolveMatchCommunityId()`** (sekitar baris 391–433).

Sebelumnya: komunitas valid bila `communities.admin_id === userId` **ATAU** user adalah anggota `community_members.status = 'approved'`.
Sekarang: komunitas valid hanya bila `communities.admin_id === userId` **ATAU** ada baris `community_hosts` untuk user itu. Pesan error baru:
`"Hanya host komunitas yang dapat memasang komunitas pada pertandingan."`

Ini satu-satunya perubahan kode dari sesi ini. Sudah dicek: tidak ada tes/string lain yang bergantung pada pesan lama `"Anda hanya dapat memasang komunitas yang Anda ikuti."`.

**Yang belum dikerjakan:** semua sisanya (UI, route, tes, e2e).

## 5. Rencana kerja yang disarankan (belum dieksekusi)

### Langkah 1 — Jadikan wizard satu komponen bersama
- Pindahkan `HostMatchWizard.tsx` menjadi komponen bersama, mis. `src/components/matches/match-wizard.tsx` (atau biarkan di tempat lama lalu re-export). Beri nama netral, mis. `MatchWizard`.
- Props baru: `communities` (hanya komunitas yang dikelola user), `cities`, `defaultProvince`, `defaultCity`, `inviteUserId?`, `inviteName?`, `initialCategory?`, `isAdmin?`, `isHost` (atau `canSelectCommunity`), `currentUserId`.
- Hapus ketergantungan pada `/api/host/matches/create` + `requireApiRole("host")` untuk pemain biasa. Pilih route tujuan berdasarkan role, ATAU satukan ke satu route dengan guard user biasa (lihat Langkah 3).

### Langkah 2 — Tambah langkah "Mode" di wizard
- Langkah baru berisi `Open Match` vs `Tantang` (label & perilaku dari `CreateMatchForm` sekarang).
- Bila `inviteUserId` ada → default `Tantang` dan lawan sudah terisi (banner "Undang Bertanding" / "Tantangan siap dikirim" dipertahankan; teks ini diuji e2e).
- Mode Tantang: tunggal butuh 1 lawan; ganda butuh partner + lawan + partner lawan. Kirim `inviteOpponent: true` dan `matchType: "private"`.
- Mode Open Match: kirim `matchType: "open"`, tanpa lawan manual, `openSlots` sesuai jenis & `hostRole`.
- Validasi klien yang harus dipertahankan (diuji): "Anda tidak dapat menantang diri sendiri.", "Setiap pemain hanya boleh mengisi satu posisi.", "Pilih pemain yang ingin Anda tantang.", "Jam selesai harus setelah jam mulai.", "MPR minimal tidak boleh lebih besar dari MPR maksimal.", "Jadwal pertandingan harus di waktu yang akan datang."

### Langkah 3 — Server: satu jalur pembuatan
Opsi yang disarankan (paling kecil risikonya):
- Ubah `/api/host/matches/create` agar memakai `requireUser`/sesi saja (bukan `requireApiRole("host")`), lalu **panggil `createOpenMatch`** (sudah dipakai route host). Route `/api/matches/create` tetap ada untuk kompatibilitas (dipakai `scripts/e2e-flows.mjs` dan klien lama) — jangan dihapus.
- Pastikan `createOpenMatch` menerima dan memvalidasi `inviteOpponent`, `matchFinder`, `repeat`, `format`, `gender`, `hostRole` untuk **semua** role. Saat ini `inviteOpponent && hostRole === "host_only"` ditolak dengan "Tantangan pribadi mengharuskan host ikut bermain." — putuskan apakah aturan itu tetap berlaku.
- `matchFinder` memanggil `sendMatchFinderInvitations` — perlu dipastikan aman untuk pemain biasa (bukan hanya host).

### Langkah 4 — Panel admin tetap khusus admin
- Panel "Susunan tim (Admin)" + "Skor akhir (opsional)" dari `CreateMatchForm` dipindah ke dalam wizard sebagai langkah/blok khusus `isAdmin`. Kirim `team1UserIds`/`team2UserIds`, lalu POST skor ke `/api/admin/matches/[id]/result` setelah match dibuat (logika `if (isAdmin && hasAnyScore)` di [create-match-form.tsx:578](src/components/matches/create-match-form.tsx#L578)).

### Langkah 5 — Komunitas: satu sumber data
- `/matches/new` harus memakai `listHostCommunities(userId)` (server-side), sama seperti `/host/matches/new`. Pemain biasa mendapat array kosong → langkah Komunitas menampilkan "Tanpa komunitas" saja (atau langkah dilewati otomatis).
- Hapus pemuatan komunitas client-side di `create-match-form.tsx` (efek `loadCommunities`, `community_members` + `communities.admin_id`).
- Server sudah diperketat (lihat bagian 4) — pertahankan.

### Langkah 6 — `/host/matches/new` jadi alias
- Opsi A: `redirect()` ke `/matches/new` (paling bersih, menghapus duplikasi). Perhatikan: halaman host saat ini juga menampilkan kartu "Mexicano" dan "Catat Hasil" (`/host/matches/mexicano`, `/host/matches/record`). Kartu itu harus tetap ada — pindahkan ke `/matches/new` (khusus host) atau pertahankan halaman hub host terpisah yang me-link ke wizard bersama.
- Opsi B: pertahankan `/host/matches/new` sebagai halaman tipis yang merender `MatchWizard` yang sama.

### Langkah 7 — Tes
Jalankan `npm run test:unit` (node --test, saat ini 373+ tes) dan `npx tsc --noEmit`.

**Tes yang akan pecah dan harus disesuaikan:**
- [scripts/unit/phase2-host-match.test.mjs:304-375](scripts/unit/phase2-host-match.test.mjs#L304-L375) — mengunci 9 langkah STEPS berurutan & jumlah `title: "` = 9; mengunci `fetch("/api/host/matches/create")`; mengunci `/matches/new/page.tsx` memuat `<CreateMatchForm`.
- [scripts/unit/phase4-player-matches.test.mjs:93-102](scripts/unit/phase4-player-matches.test.mjs#L93-L102) — mengunci `inviteOpponent: !isAdmin && isChallengeMatch`, `communityId: isAdmin ? undefined : communityId || undefined` di `create-match-form.tsx`.
- [scripts/unit/phase1-match-fixes.test.mjs:10-40](scripts/unit/phase1-match-fixes.test.mjs#L10-L40) — mengunci label `"Tunggal"`, `"Ganda"`, `"Tantang"`, `"Open Match"`, `matchType: isChallengeMatch ? "private" : "open"`.
- [scripts/unit/profile-location-whatsapp.test.mjs:18](scripts/unit/profile-location-whatsapp.test.mjs#L18) — `create-match-form.tsx` harus tetap mengimpor `@/lib/constants/location` dan memakai `DEFAULT_PROVINCE`/`DEFAULT_CITY_NAME`.
- [scripts/unit/profile-notifications.test.mjs:47](scripts/unit/profile-notifications.test.mjs#L47) — `router.push('/matches/${json.matchId}')` tanpa `router.refresh()`.
- [scripts/unit/rating-tier.test.mjs:111](scripts/unit/rating-tier.test.mjs#L111) — `RATING_TIER_OPTIONS.map` di form.
- [scripts/unit/security.test.mjs:32](scripts/unit/security.test.mjs#L32) — `disabled={...isSubmitting...}`.
- [scripts/unit/mexicano-host-ui.test.mjs](scripts/unit/mexicano-host-ui.test.mjs) — `/host/matches/new/page.tsx` harus tetap memuat Mexicano + Catat Hasil dan **tidak** memuat `href="/matches/new"`.
- [scripts/unit/phase6-workflow.test.mjs:60-75](scripts/unit/phase6-workflow.test.mjs#L60-L75) — `/api/matches/create` tetap ada, tanpa gate host.
- [scripts/unit/match-gender-league-cancel.test.mjs](scripts/unit/match-gender-league-cancel.test.mjs) — `assertCategoryGender` hanya dipanggil di dalam `if (tournamentId)`.

**E2E yang menyentuh alur ini:**
- [tests/e2e/helpers.ts:151](tests/e2e/helpers.ts#L151) `createOpenMatchViaUi` — klik tombol `/open match/i`, isi `#title`, `#matchDate`, `#startTime`, `#courtName`, `#province`, `#cityName`, `#minRating`, `#maxRating`, submit `/^buat pertandingan/i`.
- [tests/e2e/admin-review.spec.ts:90-170](tests/e2e/admin-review.spec.ts#L90-L170) — `createChallengeViaUi` (klik `/^Tantang/`, isi `#singlesOpponent`, submit `/^Buat Pertandingan$/`) dan `createOpenMatchViaUi` (submit `/^Buat Pertandingan Terbuka$/`).
- [scripts/e2e-flows.mjs:438](scripts/e2e-flows.mjs#L438) & `:587` — GET `/matches/new?invite=<id>` harus 200 dan memuat teks "E2E doubles-opponent" / "Undang Bertanding" / "E2E invitee".

> Semua ID form (`#title`, `#matchDate`, `#startTime`, `#courtName`, `#province`, `#cityName`, `#minRating`, `#maxRating`, `#singlesOpponent`, `#openSlots`) dan label tombol sebaiknya **dipertahankan** supaya e2e tidak perlu diubah besar-besaran.

### Langkah 8 — Dokumentasi
Tambah bagian baru di [docs/PROGRESS.md](docs/PROGRESS.md) mengikuti gaya entri yang sudah ada (judul `## Phase N — ... (YYYY-MM-DD)`, lalu poin-poin + bagian "Verifikasi" berisi jumlah tes, tsc, lint, build).

## 6. Working tree — PENTING

`git status` **sudah kotor sebelum sesi ini** dan itu bukan hasil pekerjaan sesi ini. Jangan revert/commit tanpa bertanya. File yang sudah dimodifikasi sebelumnya: `scripts/unit/*` (6 file), `src/app/(protected)/profile/*`, `src/app/api/host/matches/create/route.ts`, `src/app/api/leaderboard/route.ts`, `src/app/host/matches/new/HostMatchWizard.tsx`, `src/app/leaderboard/leaderboard-client.tsx`, `src/app/page.tsx`, `src/components/matches/create-match-form.tsx`, `src/components/matches/match-detail-client.tsx`, `src/lib/community/*`, `src/lib/errors.ts`, `src/lib/matches/*`, `src/lib/services/match-service.ts`, `src/lib/services/player-service.ts`.

File untracked (kemungkinan sisa debug, jangan dihapus tanpa konfirmasi): `scripts/tmp-db-query.mjs`, `scripts/unit/avatar-url.test.mjs`, `src/components/matches/match-rules-card.tsx`, `src/lib/profile/`, `tests/e2e/tmp-repro*.spec.ts`, `tmp-join-live.json`, `tmp-join-live.sql`.

**Satu-satunya perubahan dari sesi ini:** `resolveMatchCommunityId()` di `src/lib/services/match-service.ts` (lihat bagian 4).

## 7. Catatan lingkungan

- Node lokal `v20.12.0`, npm `10.5.0`, `node_modules` sudah ada.
- `package.json` `engines: node 22.x` — hanya peringatan.
- Perintah: `npm run test:unit`, `npx tsc --noEmit`, `npm run lint`, `npm run build`.
- E2E Playwright butuh `.env.test.local` (sudah ada) dan server dev; spec auto-skip bila env akun tidak lengkap.
- Zona waktu platform: **WITA (GMT+8)** — jangan pakai UTC untuk "hari ini".

## 8. Hal yang masih perlu keputusan pengguna (tanyakan hanya jika benar-benar perlu)

1. Apakah aturan `"Tantangan pribadi mengharuskan host ikut bermain."` (menolak `inviteOpponent` + `hostRole: "host_only"`) tetap berlaku untuk pemain biasa?
2. Apakah "Carikan Lawan" (`matchFinder`) boleh dipakai pemain biasa, atau tetap khusus host?
3. Setelah disatukan, apakah `/host/matches/new` menjadi `redirect()` ke `/matches/new`, atau tetap halaman tipis yang merender wizard yang sama?
