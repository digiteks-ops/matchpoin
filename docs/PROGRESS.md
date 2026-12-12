# MATCHPOIN — Refactor Progress

Branch: `refactor/supabase-lean` (never commit this work to `main` directly)
Base tag: `pre-refactor`

| Phase | Status | Evidence / next step |
| --- | --- | --- |
| 0 — Discovery | DONE | Stack mapped, `docs/FEATURES.md`, baseline lint/typecheck/build recorded |
| 1 — Audit | DONE | `docs/AUDIT.md`; critical items fixed (MySQL runtime deps, auth path drift, middleware) |
| 2 — Cleanup | PARTIAL | Legacy MySQL modules retained for rollback; `/mysql/*` pages redirect to Supabase screens; `/api/mysql/*` are aliases. Deletion of dormant modules deferred until production sign-off |
| 3 — Supabase migration | DONE | Migrations 00009–00019 applied (00015 chat RLS, 00016 registration write path, 00017 admin role/RLS, 00018 OAuth trigger, 00019 storage); admin seed run (5 IKA17 categories, quota 24) |
| 4 — Verify features | PARTIAL | typecheck, lint, build, unit/migration tests green. Live Google provider and storage upload checks are manual |
| 5 — GitHub | PARTIAL | `refactor/supabase-lean` pushed to origin. PR merge to `main` pending |
| 6 — Vercel | PARTIAL | Production deploy requires merge/Production Branch switch + env vars (`SUPABASE_SERVICE_ROLE_KEY`, Supabase URL/anon key, `NEXT_PUBLIC_SITE_URL`) |
| 7 — Final report | NOT STARTED | After production deploy verification |

## Phase 5K — Reset data uji, klasemen global, tanpa pendaftaran (2026-12-09)

- **Reset data uji**: seluruh pertandingan, peserta, hasil, rating history, pesan/notifikasi, dan peserta turnamen dihapus dari database live. Akun yang dipertahankan: `aabdiar@gmail.com`, `ahmadfaisalqayyum@gmail.com`, dan admin `matchpoin.id@gmail.com`. Lima turnamen tetap ada tanpa peserta. Restore point: `backups/harddelete-2026-12-09T13-17-19-548Z`.
- **Klasemen global**: `buildGlobalStandings` menggantikan `buildQualificationStandings`. Entri dibentuk dari pemain yang benar-benar bermain pada pertandingan berstatus `confirmed`, bukan dari tabel `tournament_participants`; filter `matches.community_id` dihapus sehingga pertandingan buatan host maupun pemain biasa dihitung. Peringkat tetap MPR tertinggi → kemenangan → selisih game → game dimenangkan → jumlah main → nama.
- **Tanpa pendaftaran khusus**: `/tournament/daftar` kini hanya menampilkan klasemen global per kategori (tanpa tombol daftar, modal 3 langkah, partner, WhatsApp, atau eligibility). Copy `/tournament` dan `docs/TOURNAMENT-LIGA-SEASON-1.md` diselaraskan; syarat Main Event akan diumumkan menyusul.
- **Filter kelas leaderboard**: `/leaderboard` tetap menampilkan bar filter kelas MPR saat kelas terpilih belum punya pemain (empty state dirender di dalam kartu yang sama), sehingga pengguna bisa melihat kelas aktif dan berpindah kelas.
- **Migrasi 00091** (anchor MPR 1500/2500/3000/3500/4000) sudah diterapkan di live dan dicatat di `schema_migrations`.

### Audit rilis klasemen global (2026-12-09)

- **Query klasemen**: `getLeagueOverview` memakai `match_results!inner(...)` + `.eq("match_results.status", "confirmed")`, sehingga hanya hasil terkonfirmasi yang diambil dari database. Unit test `scripts/unit/league-main-event.test.mjs` mengunci bentuk query ini.
- **Verifikasi DB live**: satu laga uji + satu hasil `confirmed` disisipkan, `/api/leagues/mens_singles` mengembalikan 2 entri klasemen dengan menang/kalah dan selisih game yang benar, lalu laga uji dihapus. Setelah cleanup: `matches=0`, `match_results=0`, `match_participants=0`, dan API kembali `standings: []` — tidak ada data uji yang tertinggal.
- **Gerbang kualitas**: `npm run test:unit` **609/609** lulus, `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses.
- **Rilis**: commit `8b21888` (`perf(league): only load confirmed results for global standings`) di-push ke `release/audit-2026-12`; deploy produksi Vercel `dpl_BjLuZAEpqg2hkycNW6FXGy24ERDj` aktif di `https://matchpoin.web.id`.
- **Verifikasi produksi**: `/api/leagues/mens_singles`, `/api/leagues/mens_doubles`, `/api/leagues/womens_doubles` → 200 dengan `standings: []` (empty state, bukan error); `/tournament/daftar` → 200.
- **Keputusan rilis**: endpoint lama `/api/tournaments`, `/api/tournaments/register`, dan `/api/tournaments/[id]/partners` dibiarkan dorman (tanpa UI) dan penghapusannya ditunda ke fase berikutnya; lima file `.pptx`/`.docx` tetap uncommitted (juga di-ignore `.vercelignore`); cache klasemen 60 detik **belum** ditambahkan pada rilis ini agar perubahan query terverifikasi lebih dulu — dicatat sebagai follow-up.
- **Risiko tersisa**: 2 turnamen `cancelled` (`mixed_doubles`, `womens_doubles Beginner–Intermediate`) masih ada di DB; klasemen kosong sampai ada laga nyata; `/tournament/daftar` masih memicu query per kategori tanpa cache.

## Phase 5L — Permohonan bergabung terbuka untuk semua & aksi batal di mobile (2026-12-10)

- **Daftar permohonan terlihat semua**: `showPendingRequests` di `match-detail-client.tsx` tidak lagi digerbangi `viewer.isOrganizer`; kartu `Permohonan Bergabung` tampil untuk host, peserta, dan pengunjung selama pertandingan `open` dan ada permohonan. Tombol **Terima**/**Tolak** tetap dirender hanya di dalam `viewer.isOrganizer && (...)`, dan deskripsi kartu menyesuaikan peran. Tidak perlu perubahan RLS: policy `participants are publicly readable` (00004) dan `MATCH_SELECT` yang menyertakan `match_participants` sudah membawa baris `pending` ke semua pembaca.
- **Aksi batal di mobile**: kartu Aksi mobile dirender juga untuk pemohon (`viewer.isPending`), sehingga `Batalkan Pengajuan Slot` (dan tautan WhatsApp host) tersedia di layar kecil. Desktop tetap memakai kartu Aksi sidebar.
- **Nama admin tidak lagi "Pemain"**: `getProfilesForUsers` memakai `createAdminClient() ?? supabase` untuk batched lookup `users`/`player_ratings`/`player_exp`. Admin dan profil privat tidak ada di view `public_players`, sehingga penyelenggara (mis. `matchpoin.id@gmail.com` → "MatchPoin") sebelumnya jatuh ke label fallback "Pemain".
- **Verifikasi**: `npm run test:unit` **627/627** lulus (tes baru `match-detail-layout` untuk visibilitas permohonan dan `match-profile-name.test.mjs`), `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses.

## Phase 5J — Form buat pertandingan: slot di langkah Mode, hapus pemain, aturan pasangan (2026-12-02)

- **Slot masuk ke langkah Mode**: langkah ``Slot & Pemain`` dihapus dari `STEPS` (kini 9 langkah); jumlah slot pemain diketik manual lewat input `openSlots` di langkah ``Mode`` dengan teks bantuan minimal slot dan total pemain. Ringkasan wizard memakai `effectiveFormat` sehingga badge format ikut format yang benar-benar dikirim.
- **Mexicano otomatis**: `autoMexicano` menyalakan format Mexicano begitu total pemain (host + slot dibuka) lebih dari 4, dan pemilih format manual diganti kartu penjelasan agar tidak bisa menimpa hasil otomatis. Payload kirim tetap `format: effectiveFormat`.
- **Mode Tantang tanpa isian slot**: cabang Tantang hanya menampilkan `PlayerPicker` (partner host, lawan, partner lawan) plus keterangan ``Slot otomatis: 1 vs 1 / 2 vs 2``; `openSlots` tidak dikirim pada mode ini.
- **Cari pemain dengan mengetik**: seluruh slot pemain di `/matches/new` memakai `PlayerPicker` (combobox pencarian) — bukan `<select>` — termasuk tim admin.
- **Hapus pemain terdaftar**: fungsi baru `removeMatchParticipant` (khusus host, menolak baris host sendiri, hanya saat status `open`/`full`) mengubah metadata peserta menjadi `cancelled` (atau `rejected` untuk permohonan pending), mencatat `removed_by`/`removed_at`, menyinkronkan `current_players`, membuka kembali status `full` → `open`, dan memperbarui anggota chat. Baris peserta tidak dihapus dan `left_at` sengaja tidak diisi supaya pemain yang sama masih bisa mendaftar lagi lewat `join_match` (tabel punya indeks unik `match_id, user_id`). Rute baru `POST /api/matches/[id]/remove-player`; tombol hapus (`UserMinus`) muncul di baris pemain pada susunan tim dan daftar pemain rotasi/Mexicano. `MATCH_SELECT` kini ikut membaca `left_at` agar peserta yang keluar tidak lagi tampil di susunan (pembacaan `left_at` pada susunan tim juga membuat baris `leave_match` konsisten disembunyikan).
- **Bermain 2 kali dalam 7 hari tidak lagi diblokir**: `SAME_PAIR_MAX_MATCHES` naik dari 2 ke 3, sehingga `assertChallengePairLimit` dan `exceedsPairLimit` baru menandai pertandingan ketiga; ambang `loadRepeatedPairs` di admin juga memakai konstanta yang sama.
- **Host tampil di `/matches/mine`**: kartu Pertandingan Saya memuat `CommunityLogo`/avatar host dan ``Host: <PlayerName>`` persis seperti kartu `/matches`, ditambah hitungan pemain terkonfirmasi.
- **Verifikasi**: `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run test:unit` **475/475** lulus (`scripts/unit/match-remove-player.test.mjs` baru, `scripts/unit/phase2-host-match.test.mjs` mengikuti wizard 9 langkah, `scripts/unit/phase4-player-matches.test.mjs` mengikuti batas pasangan 3, `scripts/supabase/match-card-host.test.mjs` mengunci kartu `/matches/mine`).

## Phase 5I — Referral dari share laga, nama Liga Komunitas, seed komunitas (2026-12-02)

- **Share laga + referral**: tautan berbagi pertandingan sekarang memakai `matchShareUrl()` dan membawa `?ref=<kode komunitas/host>`. Kode diambil dari komunitas yang terpasang pada laga, lalu fallback ke komunitas milik penyelenggara. Halaman login meneruskan `ref` ke pendaftaran dan OAuth, dan `redirectTo` dipertahankan sampai pendaftaran selesai sehingga pemain baru kembali ke detail laga. Verifikasi Playwright: kartu share host menampilkan `https://matchpoin.web.id/matches/<id>?ref=8DADD4224C`; tautan WhatsApp juga memuat kode yang sama.
- **Nama pemain Liga Komunitas**: query `users` tidak terbaca oleh pengunjung anonim di produksi sehingga semua nama jatuh ke “Pemain”. Identitas anggota dan admin komunitas kini dibaca dari view `public_players` (`display_name`), dengan fallback profil privat lewat service role. Nama admin komunitas juga ikut benar (mis. IKA17 → “Admin IKA17”, Tennis Karbos → “Bumi Tennis”).
- **Peringkat MPR**: `buildCommunityLeague` memakai `display_name` lebih dulu dan tetap mengurutkan berdasarkan MPR menurun, lalu kemenangan, selisih game, jumlah main, dan nama. Tabel liga dibuat lebih ramping di mobile (`min-w-[300px]`) dan nama panjang dipotong dengan tooltip.
- **Seed dummy komunitas**: `scripts/supabase/seed-dummy.mjs` kini menyebar 25 pemain dummy sebagai anggota `approved` ke seluruh komunitas (30 keanggotaan di 6 komunitas) dan membuat satu laga liga terkonfirmasi per komunitas bila ada pasangan sejenis. Seed juga diperbaiki agar membuat laga sebagai `open` dulu sebelum menambah peserta (guard match selesai) dan tetap jalan bila kolom `rating_history.engine_config` belum ada. Hasil: setiap komunitas punya nama, MPR, serta kolom Main/M–K yang terisi.
- **Verifikasi**: `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run test:unit` **470/470** lulus. (Statistik ini dari Phase 5I; suite bertambah pada Phase 5J.)

## Phase 5H — Rapikan layout /profile (2026-12-02)

- **Kolom kanan kosong di desktop**: kartu **Statistik & Riwayat** dipindah dari bawah grid ke dalam kolom kanan (setelah **Preferensi Matchmaking**), sehingga tinggi kolom kiri dan kanan seimbang dan tidak ada ruang kosong besar.
- **Nama panjang**: baris nama pada kartu profil sekarang `flex-wrap` dan `break-words` dengan `min-w-0`, jadi nama panjang atau badge tambahan tidak lagi mendorong tombol Edit keluar layar.
- **Header statistik responsif**: judul dan tombol **Lihat Pertandingan** sekarang bertumpuk di mobile dan baru sejajar di `sm`, dengan tombol selebar kartu di mobile.
- **Verifikasi**: `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run test:unit` **468/468** lulus. Playwright viewport 1440px dan 390px: tidak ada overflow horizontal (`scrollWidth === innerWidth`), kolom kiri/kanan sejajar dan kartu statistik mengisi kolom kanan.

## Phase 5G — Satukan lebar halaman desktop & mobile (2026-12-02)

- **Akar masalah**: halaman memakai `.container` (padding bawaan 1rem, `max-w` hanya aktif di layar ≥1536px) lalu ditimpa `max-w-3xl/4xl/5xl/6xl` yang berbeda-beda. Navbar/footer juga memakai `.container` tanpa `px-4 sm:px-6`, sehingga tepi konten tidak sejajar dan tiap halaman punya lebar berbeda.
- **Solusi**: utilitas baru `.page-shell` (`mx-auto w-full max-w-6xl px-4 sm:px-6`) di `src/app/globals.css`, dipakai navbar, footer, skeleton, layout admin, dan seluruh halaman aplikasi. Semua `container mx-auto` + `max-w-*` halaman dihapus agar lebarnya seragam **1152px** di desktop dan penuh dengan padding konsisten di mobile.
- **Halaman sempit yang sengaja dipertahankan**: kartu autentikasi, halaman legal, undangan, dan form hasil admin memakai lebar baca lebih kecil, tetapi tetap memakai padding yang sama.
- **Verifikasi**: `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run test:unit` **468/468** lulus. Pengukuran Playwright di viewport 1440px: navbar dan konten `/matches`, `/communities`, `/leaderboard`, `/players`, `/tournament` semuanya `left=144, width=1152`; di viewport 390px keduanya penuh selebar layar.

## Phase 5F — Submit skor Tantang vs Open & freeze per Match di rotasi (2026-12-02)

- **Submit skor Tantang Pemain**: seluruh slot wajib terisi (tunggal 1 vs 1, ganda 2 vs 2). Validasi server (`submitMatchResult`) membaca `is_challenge` + `max_players`; validasi klien memakai `isChallengeMatch`.
- **Submit skor Open Match**: cukup memenuhi jumlah minimum pemain yang bisa bertanding (tunggal 2, ganda 4), walaupun slot yang dibuka host belum penuh. Contoh **8 pemain / 10 slot** sekarang bisa submit dari klien maupun server.
- **Foto bukti opsional untuk host**: host tidak wajib mengunggah foto saat submit skor; pemain non-host tetap wajib. Kartu **Hasil Pertandingan** utama disembunyikan untuk host open match berotasi karena submit sudah dilakukan per card **Match**.
- **Rotasi Mexicano di detail laga**: setiap nama pemain menampilkan rating (`Abdi (3300)`), daftar memakai penomoran **Match 1, Match 2, Match 3** (bukan ronde), setiap match punya input skor + tombol **Simpan Skor**, dan match yang sudah disubmit langsung membekukan nama pemainnya. Skor disimpan sebagai match Mexicano lewat `/api/host/matches` dengan idempotency key, lalu dipulihkan dari cache lokal.
- **Freeze hanya pada match tersimpan**: setelah skor disimpan, hanya match itu yang mengunci nama pemain. Match yang belum disubmit tetap bisa ditukar pemainnya. Saat ada match tersimpan di ronde yang sama/berikutnya, pertukaran hanya dilakukan dalam ronde tersebut (`swapPlayerInRound`) agar match tersimpan tidak dibangun ulang.
- **Substitusi pemain pulang**: host tetap bisa mengganti pemain pada match yang belum disimpan walaupun jumlah main menjadi tidak rata. Pemain pengganti boleh berasal dari ronde lain, dari match tersimpan, pemain istirahat, atau pemain terdaftar yang baru ditambahkan; penambahan pemain setelah ada skor tersimpan tidak membuat ulang jadwal (`meta.signature` diperbarui agar sesi tetap pulih). Pergantian memakai `assignPlayerInRound` sehingga hanya match yang diedit yang berubah: bila pengganti sudah bermain di match tersimpan pada ronde yang sama, roster match tersimpan tetap dipertahankan, dan menukar dua pemain dalam match yang sama tidak menggandakan nama.
- **Rotasi di detail laga menyimpan jadwal**: ronde, urutan seed, dan jumlah match ikut di-cache bersama skor (format v2). Dengan begitu menambah/mengganti pemain atau memuat ulang halaman tidak menghapus status freeze match yang sudah disubmit.
- **Jumlah match tidak ikut beku**: setelah ada skor tersimpan, kolom **Jumlah match** dan tombol **+1 Match** / **Tambah Match** tetap aktif. Menambah match menyambung ronde baru di belakang lewat `appendRounds` sehingga match tersimpan beserta skornya tidak dibangun ulang; mengurangi match hanya memangkas match ujung yang belum tersimpan dan ditolak bila melewati match tersimpan terakhir (`savedMatchFloor`). Berlaku di panel rotasi detail laga maupun scheduler Mexicano.
- **Nama pemain tampil lengkap**: judul tim pada kartu hasil tidak lagi dipotong `line-clamp`/`truncate`, sehingga empat nama pemain ganda selalu terbaca (baris daftar anggota dan tim hasil memakai `break-words`).
- **Verifikasi**: `npm run test:unit` **468/468 lulus** (termasuk `phase2-rotation`, `mexicano-core`, `mexicano-rating`, `mexicano-append-rounds`, `phase2-score-rules`, dan pembaruan `security`), `npx tsc --noEmit` dan eslint bersih. Uji manual di dev server: tombol **+1 Match** menambah Match 9/10 tanpa mengubah match `r2-1` yang sudah tersimpan, dan pengurangan di bawah match tersimpan ditolak dengan pesan minimal.

## Phase 5E — Tim ganda seimbang, saran aturan, & rotasi otomatis >4 pemain (2026-12-01)

- **Tambah pemain komunitas**: host memilih **Tim A / Tim B** per pemain pada ganda, server memvalidasi kapasitas tiap tim dan menolak tim yang sudah penuh; penambahan tanpa pilihan tim otomatis menyeimbangkan 2 vs 2. Endpoint `POST /api/matches/[id]/community-players` menerima `players: [{ userId, team }]` (format lama `userIds` tetap didukung).
- **Saran aturan pertandingan**: `DEFAULT_RACE_TO_SCORE = 6`, `DEFAULT_COURT_SWITCH_AT = 3`; kartu aturan kembali menampilkan label **Saran format** dan **Saran court change** (tidak wajib). Metadata laga baru memakai nilai ini.
- **Rotasi otomatis**: Open Match ganda dengan **lebih dari 4 pemain** (atau format Mexicano) menampilkan `MatchRotationPanel` memakai generator Mexicano: saran tim seimbang berdasarkan MPR, host bisa menukar pemain per slot (jadwal ronde berikutnya dibuat ulang otomatis), input jumlah match, tombol **Acak ulang**, penanda **Seimbang/Selisih MPR**, dan rekap **Jumlah main pemain**.
- **Verifikasi**: `npm run test:unit` 421/421 lulus (termasuk tes baru `phase2-rotation`), `npx tsc --noEmit` dan eslint bersih.

## Phase 5K — Rating awal MPR per kategori diselaraskan (2026-12-09)

- **Satu tabel anchor**: `MPR_INITIAL_RATINGS` = Novice **1.500**, Beginner **2.500**, Intermediate **3.000**, Upper Intermediate **3.500**, Advanced **4.000**. Setiap anchor sama dengan `minRating` kategorinya. Kategori yang ditawarkan hanya lima; **newbie** dan **low-intermediate** bukan pilihan lagi.
- **Drift database**: `handle_new_user()` dan `apply_dtr_starting_rating()` di database live masih memakai tabel v4 dari 00069 (1000/2500/3750/4250/4750) karena 00088 menulis ulang fungsi untuk cast enum. Migrasi `supabase/migrations/00091_fix_mpr_initial_ratings.sql` menulis ulang kedua fungsi, `ensure_user_records` (default 1500), policy insert rating, default kolom, dan view `public_players` (fallback 1500).
- **Normalisasi data lama**: level `newbie` → `novice`, `low-intermediate` → `intermediate`. Pemain tanpa pertandingan di-anchor ulang ke rating kategorinya; pemain yang sudah bertanding tidak diubah. `LEVEL_ALIASES` tetap ada hanya untuk membaca metadata/akun lama, tidak pernah ditawarkan.
- **Validasi API**: `/api/profile/starting-level` dan `/api/profile` hanya menerima lima kategori sah; nilai lama ditolak.
- **Verifikasi**: `npm run test:unit` 608/608 lulus, `npm run test:rating` lulus, `npx tsc --noEmit` dan `npm run lint` bersih.

## Phase 5D — Copy kualifikasi /tournament & logo komunitas rusak (2026-12-01)

- **Copy Main Event**: teks "8 besar Beginner & 8 besar Intermediate setiap kategori" di `/tournament` diganti menjadi **"Khusus 8 Top Rank Setiap Kategori"** (badge hero, langkah Road to Main Event, dan daftar ketentuan). Deskripsi tiap kategori (Single Man, Double Man, Double Woman) menjadi **"Top 8 Rank Beginner & Intermediate lolos ke Main Event."** Copy yang sama diselaraskan di `/tournament/daftar`.
- **Logo komunitas rusak/tidak tampil**: akar masalahnya `NEXT_PUBLIC_SUPABASE_URL` yang tersimpan dengan `\` di akhir, sehingga `communityLogoUrl` menghasilkan `https://<project>.supabase.co\/storage/...`. Library Supabase mem-parse URL (backslash hilang sendiri), tetapi URL yang disusun manual ditolak optimizer Next.js (`INVALID_IMAGE_OPTIMIZE_REQUEST`) — contoh kasus logo IKA17. `normalizeSupabaseBaseUrl` di `src/lib/community/logo-core.mjs` kini memangkas spasi, `/`, dan `\` di akhir serta memvalidasi protokol sebelum URL dibuat.
- **Fallback aman**: `CommunityLogo` sekarang komponen klien yang menyimpan `src` gagal muat (`failedSrc`) dan menampilkan emblem default, bukan ikon gambar rusak; pratinjau unggahan `blob:`/`data:` dirender `unoptimized` agar tetap tampil.
- **Verifikasi**: `npm run test:unit` 407/407 lulus (termasuk regresi URL ber-backslash), `npx tsc --noEmit` dan `npm run lint` bersih, serta `/tournament`, `/tournament/daftar`, dan `/communities` dicek langsung di dev server.

## Phase 5C — Kategori MPR disederhanakan & rating awal registrasi baru (2026-12-01)

- **Lima kategori**: Novice 0–1.999, Beginner 2.000–2.999, Intermediate 3.000–3.499, Upper Intermediate 3.500–3.999, Advanced 4.000–4.999. Kategori **Low Intermediate dihapus**; Advanced menjadi kategori teratas dan mencakup 4.000–4.999. Satu sumber tetap `MPR_CATEGORIES` di `src/lib/rating/mpr-core.mjs`.
- **Rating awal saat daftar** (`MPR_INITIAL_RATINGS` / `MPR_PLAYER_LEVELS`): Novice **1.500**, Beginner **2.500**, Intermediate **3.500**, Advanced **4.000** (diganti oleh Phase 5K: Intermediate **3.000**, Upper Intermediate **3.500**). Hanya pilihan di `MPR_PLAYER_LEVELS` yang tampil di `/register` dan `/pilih-kategori`; tidak ada pilihan **competitive**. Default tanpa kategori = **1.500**.
- **Akun lama tetap valid**: `low-intermediate` dipetakan ke Intermediate (3.500), `upper-intermediate` ke 3.750, `newbie` ke 1.500, dan `competitive`/`expert` ke Advanced (4.000) lewat `LEVEL_ALIASES`. (Anchor Intermediate/Upper Intermediate diganti oleh Phase 5K menjadi 3.000/3.500.)
- **Migrasi** `supabase/migrations/00070_mpr_initial_rating_v5.sql` memperbarui `apply_dtr_starting_rating`, `handle_new_user`, dan `ensure_user_records`. Rating pemain yang sudah ada tidak diubah.
- **Kualifikasi liga**: Intermediate + Upper Intermediate masuk kelas **Intermediate**; Advanced masuk kelas **Advanced**. Batas kelas liga mengikuti batas tier Intermediate (3.000).
- **Verifikasi**: `npm run test:unit` 388/388 lulus, `npm run typecheck` bersih, `npm run test:rating` lulus.

## Phase 5B — MPR v4: Elo murni menang/kalah (2026-12-01)

- **Engine** `src/lib/rating/mpr-core.mjs`: `E_A = 1 / (1 + 10 ^ ((R_B − R_A) / 1000))`, `Delta = ROUND(130 × (S_A − E_A))`, skala integer **0–4.999**, `MPR_ALGORITHM_VERSION = 4`. Laga seimbang **+65 / −65**. Hanya menang/kalah yang dipakai; skor game, persentase game, selisih set, dan margin tidak memengaruhi MPR.
- **Enam kategori & MPR awal**: Novice 0–1.999 (1.000), Beginner 2.000–2.999 (2.500), Low Intermediate 3.000–3.499 (3.250), Intermediate 3.500–3.999 (3.750), Upper Intermediate 4.000–4.499 (4.250), Advanced 4.500–4.999 (4.750). Kategori otomatis mengikuti MPR saat ini.
- **Ganda**: rata-rata MPR tim dihitung **sebelum** laga, satu delta Elo diterapkan sama besar ke kedua pemenang dan delta negatif yang sama ke kedua yang kalah.
- **Tanpa kalibrasi/30 laga**: seluruh logika reliability, provisional, dan window 30 pertandingan dihapus. Pemain baru langsung punya MPR; MPR diperbarui setelah setiap laga valid yang difinalisasi.
- **Workflow tetap**: hanya Host/Community Admin yang membuat laga & mencatat hasil; jendela sanggahan 24 jam; MPR hanya setelah hasil dikonfirmasi/final. Pending/disputed tidak pernah mengubah MPR; WO, retired, cancelled, skor tidak valid, dan duplikat dikecualikan. `rating_history` tetap unik per `(match_id, user_id)` untuk baris aktif dan menyimpan `engine_config` + `algorithm_version = 4`.
- **UI**: registrasi menampilkan kategori + deskripsi + MPR awal; profil, leaderboard, direktori pemain, pencarian, riwayat laga, detail laga, dan UI Host/Admin memakai enam kategori dan skala baru. Race to 6 dan court change di 3 hanya **saran**, tidak divalidasi/dipaksakan; skor manual minimal 0 tanpa batas maksimum.
- **Migrasi data lama** `supabase/migrations/00069_mpr_elo.sql`: kolom `player_ratings`/`rating_history` diubah ke INTEGER 0–4.999; `initial_rating` baru diambil dari kategori pendaftaran; rating lama dipetakan proporsional per rentang kategori lalu **seluruh riwayat diputar ulang kronologis** dengan Elo v4 dari `initial_rating` baru. Tidak ada akun, pertandingan, atau riwayat yang dihapus. RPC baru: `mpr_recalculate_player_history` dan `mpr_recalculate_all_players` (service_role) untuk koreksi/backfill.
- **Verifikasi**: `npm run test:unit` 377/377 lulus, `npm run typecheck` bersih, `npm run test:rating` lulus.

## Phase 5A — QR referral, tautan sosial & domain matchpoin.web.id (2026-11-29)

- **Konfigurasi terpusat** `src/lib/site-config.ts`: `SITE_URL` (dari `NEXT_PUBLIC_SITE_URL`, fallback `https://matchpoin.web.id`, tanpa trailing slash), `SOCIALS` (Instagram/Threads + handle), dan `absoluteUrl(path)`. Semua metadata, sitemap, robots, tautan referral/QR, serta teks WhatsApp membaca dari modul ini; tidak ada domain/handle yang ditulis ulang di `src`.
- **QR referral** di kartu tautan host (`/host`): dibuat di browser dengan paket `qrcode`, isinya string yang sama persis dengan tautan yang ditampilkan/disalin (tanpa parameter tambahan). QR 1024×1024 px, margin (quiet zone) 4 modul, warna gelap di atas putih. Tombol **Download QR** mengunduh PNG `matchpoin-referral-<nama-komunitas>.png`; tombol **Salin Tautan** memberi umpan balik "Tersalin". Di mobile QR berada di bawah tautan, di desktop di sampingnya. Saat `npm run dev` tautan tetap memakai `http://localhost:3000` agar alur referral bisa diuji lokal; di produksi memakai `SITE_URL`.
- **Tautan sosial** Instagram & Threads (`@joinmatchpoin`) di footer semua halaman, dengan `target="_blank"`, `rel="noopener noreferrer"`, `aria-label`, dan target sentuh 44 px. Blok "Ikuti kami" di beranda dihapus karena menduplikasi footer secara identik.
- **Domain**: `metadataBase`, canonical, Open Graph/Twitter, sitemap, robots memakai `SITE_URL`; `NEXT_PUBLIC_APP_URL` diganti `NEXT_PUBLIC_SITE_URL` di kode dan `.env.example` (variabel lama masih didokumentasikan untuk script uji). Redirect auth/email tetap memakai origin permintaan sehingga domain baru dan localhost sama-sama bekerja.
- **Verifikasi**: unit test baru `scripts/unit/site-config.test.mjs` (6 tes) memastikan tidak ada domain/handle hardcoded di `src`; `referral-core.test.mjs` mengunci aturan localhost. Pemeriksaan browser (Playwright): QR tampil 1024×1024, unduhan 1024×1024 PNG, isi clipboard identik dengan tautan, tautan sosial benar (44 px, href, aria-label), tanpa error konsol.

## Phase 4 — Tantangan, foto bukti & peninjauan admin (2026-11-29)

- **Migrasi diterapkan ke project `flbiltsyobllkxydyufq`** lewat Supabase Management API, berurutan: `00056_community_join_requests`, `00057_community_logo`, `00058_phase4_expired_status`, `00059_phase4_player_matches`, `00060_phase4_player_matches_rls`, `00061_phase4_admin_review`. Semua idempoten; sebelumnya project hanya sampai `00055`. Catatan: hanya ada satu project Supabase (`matchpoin`), tidak ada project staging terpisah, jadi "staging" di sini adalah project yang sama dengan live.
- Verifikasi skema setelah migrasi: `community_members.status` + kolom join, `communities.logo_key/logo_updated_at`, bucket `community-logos`, enum `match_status` berisi `expired`/`declined`, `matches.is_challenge`/`expired_at`, RPC `join_match(uuid, integer)` dan `expire_stale_challenges(integer)`, bucket privat `match-proofs` + 3 policy storage, `rating_history.reversed_at/reversed_by/reversal_reason`, unique index parsial `ux_rating_history_match_user_active` (index lama dihapus), RPC `apply_match_rating_change`, `apply_match_rating_changes`, `admin_reverse_match_ratings`, `admin_resolve_match`, enum notifikasi `challenge_expired`/`result_submitted`/`result_resolved`, serta index antrean review.
- **UI polish `/admin/sengketa`:** empty state bagian **Hasil Terkonfirmasi Terbaru** dulu memakai `queue.disputed.length + queue.confirmed.length === 0`, sehingga saat hanya ada sanggahan yang tampil adalah grid kosong tanpa pesan. Sekarang kondisi per-bagian (`queue.confirmed.length === 0`), memakai komponen `EmptyState` yang sama untuk kedua bagian (ikon, judul, penjelasan), dan judul bagian menampilkan badge jumlah hasil terkonfirmasi.
- **Cron:** `/api/cron/expire-challenges` didaftarkan di `vercel.json` dengan jadwal `*/15 * * * *`, di samping `auto-confirm` yang sudah ada. Endpoint memanggil `syncExpiredChallenges` → RPC `expire_stale_challenges` (menandai tantangan `open` yang jadwalnya lewat dan belum dijawab menjadi `expired`, lalu mengirim notifikasi `challenge_expired` ke pembuat tantangan). Endpoint mengembalikan `success: true` dan baris yang berubah terverifikasi di database.
- **Smoke test E2E browser** `tests/e2e/admin-review.spec.ts` (**6/6 lulus**) menjalankan rantai penuh: pemain membuat **Tantang** → lawan menerima; pemain membuat **Open Match** → pemain kedua mengajukan slot dan host menerima; host mengirim hasil **dengan foto bukti** (kompres WebP + magic-byte check) → lawan menekan **Terima Hasil**; admin **Ganti Pemenang** (skor 8-3 → 3-8) lalu **Void** pada tantangan (status `cancelled`, hasil `rejected`, kartu hilang dari antrean), dan **Ganti Pemenang** pada open match yang sudah dikonfirmasi; cron kedaluwarsa memverifikasi status `expired` + notifikasi. Test memakai akun uji di `.env.test.local` dan membersihkan match ber-prefix `E2E-Review-` setelah selesai.
- **Bug notifikasi keputusan admin:** langkah notifikasi di `adminResolveMatch` membaca konteks pertandingan dengan klien sesi admin. Karena tantangan bersifat privat, policy RLS `matches are publicly readable` menyembunyikan baris tersebut sehingga lookup gagal (`Pertandingan tidak ditemukan`) dan notifikasi `result_resolved` tidak terkirim (hanya match publik yang lolos). Lookup sekarang memakai service-role client (`getMatchContext(matchId, adminClient)`), sama seperti klien yang dipakai untuk penerapan rating. Diverifikasi di database: setiap aksi admin (change_winner + void pada tantangan, change_winner pada open match) kini menghasilkan 2 notifikasi `result_resolved` (satu per peserta).
- Uji unit `scripts/unit/admin-review-ui.test.mjs` (7 tes) mengunci perbaikan empty state, guard halaman admin, route keputusan admin, lookup notifikasi lewat service role, dan registrasi cron. `npm run test:unit` **308/308**, `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses.
- **Catatan environment:** `SUPABASE_SERVICE_ROLE_KEY` bertipe `sb_secret_...` di `.env.local`/`.env.test.local` sudah dicabut (HTTP 401). Key `service_role` JWT legacy yang valid sudah ada tetapi tanpa nama variabel di `.env`; nilainya dipindahkan ke `SUPABASE_SERVICE_ROLE_KEY` di kedua file env lokal. Password `TEST_PLAYER2` tetap `Password123!` (sempat salah direset saat diagnosis lalu dikembalikan).

## Phase 4 — Mexicano rating balance & safe override (2026-11-29)

- Pairing Mexicano kini memakai `player.rating` yang dikirim scheduler ke `src/lib/matches/mexicano-core.mjs`, bukan hanya urutan pilihan host. Bila seluruh roster punya rating valid, kekuatan diurutkan dari rating tertinggi dan nilai rating asli dipakai untuk menghitung keseimbangan.
- Ganda: dari tiga kemungkinan susunan tim pada setiap lapangan, susunan dengan selisih total rating paling kecil yang dipilih. Variasi partner hanya menjadi tie-breaker saat selisihnya sama persis, sehingga match tetap seimbang tanpa partner yang itu-itu saja.
- Tunggal: lawan dipilih dari pasangan dengan rating paling berdekatan. Riwayat lawan diberi penalti besar supaya pasangan baru diprioritaskan selama masih tersedia, lalu semua pasangan tetap muncul sebelum lawan berulang.
- Bila rating roster belum lengkap, mesin kembali ke perilaku lama: urutan daftar/seed menjadi peringkat kekuatan. Fallback ini deterministik dan tidak mengubah hasil untuk roster tanpa rating.
- Override manual tetap tersedia lewat slot pemain, tetapi dibatasi oleh `isSwapSafe`: tukar pemain diblokir bila ronde yang diedit atau ronde setelahnya sudah punya skor tersimpan. Slot pemain juga dinonaktifkan pada match tersebut, jadi skor dan hasil ranking tidak bisa berubah tanpa sengaja.
- Setelah skor pertama tersimpan, perubahan struktural (tambah/hapus/urutkan pemain, ganti mode, jumlah match, generate ulang, tambah match) dikunci. Tombol **Mulai Sesi Baru** memberi jalan keluar tanpa menghapus skor yang sudah dikirim ke server. Kategori skor ikut terkunci agar satu sesi tidak mencampur kategori ranked.
- Kartu match menampilkan total rating Tim A/Tim B dan selisihnya, sehingga host bisa melihat keseimbangan sebelum menyimpan hasil. Hasil yang diinput host tetap `is_ranked: true` sesuai aturan Phase 2.
- Verifikasi: `npm run test:unit` **253/253** (termasuk 8 tes baru di `scripts/unit/mexicano-rating.test.mjs`), `npx tsc --noEmit` bersih, `npm run lint` bersih, dan `npm run build` sukses.

## Open matches — konfirmasi WhatsApp host (2026-11-29)

- Alur open match yang sudah ada dipakai ulang: host membuat slot terbuka, pemain menekan **Ajukan Slot** (atau memilih tim host/lawan untuk ganda), host menerima/menolak lewat kartu **Permohonan Bergabung**, dan pemain dapat membatalkan permohonan selama statusnya masih `pending`.
- Panel permohonan pemain kini menampilkan tombol **Chat WhatsApp Host**. Nomor host diambil lewat service role (`users.phone`) lalu dinormalkan menjadi `62...` oleh `whatsappChatUrl`, sehingga tautannya mengikuti format `https://wa.me/62xxxxxxxxx` dan sudah berisi pesan konfirmasi.
- Nomor host hanya dimuat untuk pemohon `pending` atau peserta yang sudah diterima, bukan untuk pengunjung biasa. Peserta terkonfirmasi tetap melihat tombol yang sama di panel aksi.
- Pertandingan umum di luar turnamen tetap bebas gender: validasi kategori hanya berjalan saat `tournamentId` terisi, dan `join_match` tidak memeriksa gender.
- Verifikasi: `npm run test:unit` **245/245**, `npx tsc --noEmit` bersih, `npm run lint` bersih (build tidak dijalankan karena dev server port 3000 sedang aktif).

## Phase 2 — Ranked vs unranked matches (2026-11-29)

- `supabase/migrations/00055_ranked_matches.sql` menambah `matches.is_ranked`, `ranked_by`, dan `ranked_at`. Pertandingan yang dibuat pemain default **unranked**; hanya hasil yang dimasukkan Host/Admin yang menjadi **ranked**.
- Guard database `trg_enforce_match_ranked_flag` membekukan kolom `is_ranked` untuk request authenticated, sehingga pemain tidak bisa menandai pertandingan sendiri sebagai ranked. Penulisan hanya lewat service role (host record / admin result).
- Rating dipusatkan di `applyVerifiedMatchRatings` (`src/lib/services/rating-service.ts`). Fungsi mengembalikan lebih awal tanpa menyentuh `rating_history`/`player_ratings` bila `matches.is_ranked = false`; dengan begitu alur konfirmasi, sanggahan, auto-confirm, turnamen/liga, dan Mexicano semuanya tunduk pada aturan yang sama.
- Hasil yang dimasukkan host lewat `/host/matches/record` dan Mexicano langsung disimpan `is_ranked = true`. Hasil admin (`/api/admin/matches/[id]/result`) juga ranked. Host yang mengirim hasil lewat alur normal diverifikasi role-nya lebih dulu.
- Backfill hanya memberi label: pertandingan yang sudah punya `rating_history`, atau yang ditandai `metadata.recorded_by_host`, menjadi ranked. Tidak ada rating historis yang dihitung ulang.
- UI menampilkan badge **Ranked** / **Unranked** (`src/components/matches/match-rank-badge.tsx`) di daftar pertandingan, aktivitas terbaru, detail pertandingan, halaman Catat Hasil, dan Mexicano. Detail pertandingan menjelaskan bahwa hasil casual tidak mengubah MPR.
- Label tombol pencatatan hasil diganti menjadi **Catat Hasil** (tanpa kata "Presisi") di `/host/matches/new`, `/host/matches/record`, Mexicano, dan dokumentasi.

## Liga Tennis IKA17 + match fix (2026-11-19)

- Match creation failed because live `matches.court_id` was still `NOT NULL` while manual courts are stored in `metadata`; `supabase/migrations/00014_match_and_league_ika17.sql` drops the constraint. The service now uses the shared roster builder for singles/doubles and marks private matches correctly.
- `00014` also adds the league columns, pending/accepted/rejected registration model, RBAC functions, and registration/approval RPCs used by `/tournaments`, `/admin/tournaments`, and `/admin/tournaments/[id]`.
- `npm run db:seed-admin` creates/updates the admin account from `ADMIN_EMAIL`/`ADMIN_PASSWORD` and seeds the 5 IKA17 categories (quota 24).
- Verification: `npm run typecheck`, `npm run lint`, roster/registration/RBAC/logout tests, and `npm run build` pass. Live Supabase verification still requires applying `00014` and running the seed.

## Phase 2 Part A/B (2026-11-20)

- **Chat RLS recursion** — `00015_fix_chat_rls_recursion.sql` replaces self-referencing `conversation_members` policies with `public.is_conversation_member()` (SECURITY DEFINER). Test: `npm run test:supabase-chat`.
- **Tournament registration** — `00016_fix_registration_write_path.sql` relaxes audit constraints (`submitted`, nullable `previous_status`, `accepted`) and adds approval columns. UI keeps loading/disabled/duplicate guards and shows "Menunggu Persetujuan". Test: `npm run test:supabase-registration`.
- **Open singles** — roster builder accepts `matchType=open` for singles; API/service only require an opponent for private singles; form has "Pilih Lawan"/"Open Match"; empty slot shows "Terbuka" + Gabung; host notified on join. `join_match` keeps row lock/duplicate/capacity guards. Tests: `test:mysql-roster`, `test:supabase-open-match`.
- **Host name on cards** — one batched `public_players` lookup (plus fallback) resolves organizer name/avatar; fallback "Pemain". Test: `test:supabase-match-card`.
- **/auth/login** — `/auth/login` redirects to `/login`; auth error boundary + Indonesian query-error mapping. Test: `test:supabase-auth-login`.
- **Admin dashboard** — `00017_admin_role_and_registration_rls.sql` adds `role` with a self-escalation trigger, `public.is_admin()` overloads, own-registration RLS, aggregate quota RPC, filtered/bulk admin list, optional decline reason. Admin area has its own layout/guard; admins are routed from `/dashboard` to `/admin` and lose player nav. Test: `test:supabase-admin`.
- **Google OAuth** — `00018_oauth_profiles_trigger.sql` fills `profiles` from provider metadata; callback handles denied consent, missing code, exchange failure, and provider accounts without email; branded "Mengalihkan ke …" overlay; README setup guide. Test: `test:supabase-oauth`.
- **Image uploads** — client compression (≤300 KB, WebP, 1280 px / 512 px avatars), JPG/PNG/WEBP validation, 10 MB original cap, buckets `avatars`/`match-results` with owner/participant policies, old avatar deletion, match-photo deletion on remove. Test: `test:supabase-storage`.

## Phase 3 Part A — database/query performance (2026-11-20)

- Match lists embed `match_participants` in the match query: `/matches` and `/matches/[id]` drop from 3 to 2 DB round trips; dashboard from 4 to 3.
- List payloads use explicit columns (`public_players`, admin player list) and bounded limits (admin tournaments 200, league registrants 1000).
- `00021_perf_indexes_and_rls.sql`: 7 hot-path indexes plus `(select auth.uid())` policies and definer helpers (`is_match_member`, `is_match_organizer`). Policy names and access rules unchanged.
- Realtime: fallback polling only while disconnected (60 s) and `removeChannel` on unmount.
- Measurement tooling: `00020_query_explain_tool.sql` + `npm run db:explain` (plans) and `npm run db:time` (REST medians).
- Measured numbers pending valid local Supabase credentials: the current `.env`/`.env.local` service key returns `Unregistered API key`. Run `npm run db:time` before applying `00021`, then again after, on a machine with the current project keys.

## Phase 3 Part B — frontend performance + deployment readiness (2026-11-20)

Findings and fixes:

| Problem | Location | Impact | Fix |
| --- | --- | --- | --- |
| Session + roles queried repeatedly per request | `supabase-auth.ts`, `rbac-service.ts`, guards | 2–3 extra Supabase calls on protected pages | `React.cache()` around `getSupabaseSession` and `getUserRoles` |
| No route-level loading UI | `src/app/**` | Blank area while server renders | 13 `loading.tsx` skeletons (shared `PageSkeleton`) |
| Full reload for internal notifications | `notification-bell.tsx` | Lost client state, extra document request | `router.push()` |
| Heavy client views shipped eagerly | `/matches/[id]`, `/admin/settings`, `/admin/tournaments/[id]` | Larger initial JS execution | `next/dynamic` code splitting (defers hydration; Next's reported First Load JS is unchanged) |
| Cities re-fetched on every profile view | `public-player-service.ts` | Repeated DB reads for static data | `unstable_cache` (1 h, tag `cities`) |
| Vercel functions in default region | `vercel.json` | Extra latency to Supabase (Singapore) | `regions: ["sin1"]` |

Measurements (local prod server, 3-run median TTFB): before → after

| Route | Before | After |
| --- | --- | --- |
| `/` | 0.086 s | 0.057 s |
| `/login` | 0.071 s | 0.070 s |
| `/matches` | 0.647 s | 0.668 s |
| `/tournaments` | 0.043 s | 0.064 s |
| `/players` | 0.047 s | 0.061 s |
| `/leaderboard` | 0.047 s | 0.056 s |
| `/dashboard` (redirect) | 0.008 s | 0.010 s |
| `/admin` (redirect) | 0.007 s | 0.004 s |

Local DB credentials are invalid (`Unregistered API key`), so `/matches` timing is dominated by the failing data call and the remaining deltas are within noise. No improvement is claimed for TTFB. Bundle: shared JS 87.2 kB unchanged; `/matches` 99.3 kB; `/dashboard` 95.8 kB; `/matches/[id]` 190 kB. Lighthouse was not available in this environment.

## Next step

1. Merge `refactor/supabase-lean` → `main` (or set Vercel Production Branch) and redeploy.
2. Verify production env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_DEFAULT_TIMEZONE`.
3. Smoke-test on production: Google login (new + cancel), avatar upload, match-result upload, player registration → admin approve, admin `/admin` guard, non-admin 403 on approve/reject.
4. Only after sign-off: optional Phase 2 cleanup (remove dormant MySQL modules) and the MySQL→Supabase data import.


## MPR rating system (2026-11-25)

- DTR (Dynamic Tennis Rating) diganti MPR (MatchPoin Rating). Core ada di `src/lib/rating/mpr-core.mjs` (dipakai rating engine, simulasi admin, dan script CLI); nama file lama `dtr-core` dihapus.
- Rating awal semua pemain baru = **1000**, apa pun kategori awal yang dipilih saat mendaftar. Kategori hanya disimpan sebagai `self_assessed_level` (`player_ratings.starting_rating_set_at` mengunci pilihan sekali).
- K tetap 80 sehingga laga seimbang bergerak +40 / -40; kemenangan atas lawan lebih tinggi mendekati +80, kekalahan dari lawan lebih rendah mendekati -80. Kalibrasi 2 pertandingan pertama sebelum rating jadi ranking resmi (`MPR_CALIBRATION_MATCHES`, `mprIsCalibrating`). Doubles memakai rata-rata tim dan kedua rekan mendapat perubahan yang sama.
- Batas tingkat MPR: Beginner 0-1099, Intermediate 1100-1599, Advanced 1600-1999, Expert 2000+. Satu sumber: `MPR_CATEGORIES`; UI (`rating-tier-core.mjs`) menurunkan rentang dari situ.
- `supabase/migrations/00041_mpr_rating.sql`: default kolom rating 1000, policy RLS insert 1000, `apply_dtr_starting_rating` dan `handle_new_user` memakai 1000, dan view `public_players` mempublikasikan rating semua pemain (tidak lagi disensor `show_rating`). Migrasi ini belum diterapkan ke Supabase.
- Verifikasi: `npm run test:unit` 107/107, `npm run test:rating` lulus, `npx tsc --noEmit` bersih, `npm run lint` bersih.

## Liga IKA17 tanpa pilih level (2026-11-25)

- Kategori liga kini 4: **Single Man**, **Double Man**, **Double Woman**, **Double Mix**. womens_doubles_intermediate dihapus dan digabung ke womens_doubles (migrasi `00042_league_classes_from_rating.sql`).
- Pendaftaran tidak lagi memilih level. Pemain hanya memilih kategori dan partner (untuk ganda) serta menyatakan belum pernah ikut PORDA/PORPROV/PON.
- Kelas liga dibentuk otomatis dari hasil pertandingan: **Beginner** bila MPR < 1100, **Intermediate** bila MPR >= 1100 (`ika17ClassOfRating`, batasnya diambil dari tier Intermediate `MPR_CATEGORIES`). Kategori ganda memakai rata-rata MPR kedua pemain (`ika17TeamRating`), baik untuk kelas maupun peringkat.
- 8 besar Beginner **dan** 8 besar Intermediate setiap kategori lolos ke Main Event, dengan syarat minimal 17 pertandingan (`IKA17_MIN_MATCHES`). Kuota 24 peserta/tim sudah dihapus (lihat bagian berikutnya).
- File yang berubah: `src/lib/tournaments/ika17-core.mjs` + `ika17.ts` + `ika17-core.d.mts` (sumber tunggal 4 kategori, kelas, rata-rata MPR), `competition-registration-core.mjs` (tanpa validasi level), `/api/tournaments/register` (tidak mengirim level), `/tournaments` dan `/league` (tanpa pemilih level, teks aturan baru), `tournament-leaderboard.tsx` (filter kelas + 8 besar per kelas), `competition-service.ts` (level/rating dari MPR tim), `seed-admin.mjs` dan `seed-dummy.mjs` (4 kategori, tanpa level).
- `register_for_competition` versi 00042 mempertahankan signature 5 parameter (`p_playing_experience` diabaikan, disimpan NULL) agar pemanggil lama tidak patah; kolom `playing_experience` tetap ada untuk data historis.
- Verifikasi: `npm run test:unit` 107/107, `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses. Migrasi 00042 belum diterapkan ke Supabase.

## MPR +40/-40, kalibrasi 2 match, aktivitas /matches (2026-11-25)

- Skala MPR disesuaikan: **Beginner 0-1099, Intermediate 1100-1599, Advanced 1600-1999, Expert 2000+**. Pemain baru mulai dari **1000** (kategori Beginner).
- Sistem poin: K tetap **80** sehingga laga seimbang bergerak **+40 / -40**; dinamis terhadap selisih rating lawan (menang lawan lebih tinggi mendekati +80, kalah dari lawan lebih rendah mendekati -80). Doubles tetap memakai rata-rata MPR tim.
- **Kalibrasi 2 pertandingan** (`MPR_CALIBRATION_MATCHES`): rating tetap bergerak, tetapi belum dianggap ranking resmi sampai 2 match selesai. UI menampilkan badge "Kalibrasi" di leaderboard dan penanda "(K)" di kartu pemain.
- `/matches` kini punya bagian **Aktivitas Pertandingan Terbaru** yang terbuka untuk semua pemain: daftar pertandingan selesai, pemain kedua tim, skor, dan pemenang. Implementasi di `src/lib/services/match-activity-service.ts` (hanya `status = completed`, memakai `public_players` untuk nama/avatar/MPR).
- File uji baru: `scripts/unit/match-activity.test.mjs`. Nilai K/tier/starting rating diperbarui di `mpr.test.mjs`, `rating-tier.test.mjs`, `starting-rating.test.mjs`, `simulation.test.mjs`, `tournament-categories.test.mjs`, dan `scripts/test-rating.mjs`.
- Feed aktivitas menghormati RLS: match `is_private = true` hanya terlihat oleh host/peserta, sehingga tamu hanya melihat match publik. Data dummy lama semuanya private; `seed-dummy.mjs` kini membuat match uji sebagai publik.
- Perbaikan bug seed: `current_players` diisi 2/1 saat insert match membuat trigger roster melampaui `max_players` sehingga insert `match_participants` gagal diam-diam (77 match selesai tanpa peserta). Nilai awal diubah ke 0 dan error insert peserta sekarang dilaporkan.
- Verifikasi: `npm run test:unit` 113/113, `npm run test:rating` lulus, `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses.

## Kalkulator rating + penghapusan limit peserta (2026-11-25)

- Menu **admin → simulasi** mendapat kalkulator perubahan rating (`src/app/admin/simulasi/rating-calculator.tsx`): masukkan MPR dua pemain, lihat poin untuk kedua kemungkinan hasil. Contoh A 1000 vs B 1300: A menang **+68** (B -68), B menang A **-12** (B +12). A 1000 vs B 1000: **+40/-40**. Kalkulator memanggil `calculateMprSingles` yang sama dengan pertandingan sungguhan.
- Batas **24 peserta** turnamen/liga dihapus: `IKA17_QUOTA = null`, blok kuota di `00042_league_classes_from_rating.sql` dan `src/lib/mysql/competition-registration-core.mjs` dibuang, UI `/tournaments` dan `/league` menampilkan "Peserta diterima"/"Pendaftar" tanpa persentase kuota.
- Perbaikan `ika17TeamRating`: nilai `null`/`undefined` tidak lagi dianggap 0 sebelum `Number()`, sehingga rata-rata MPR tim tidak turun palsu.
- Uji baru `scripts/unit/mpr-spec.test.mjs` mengunci spesifikasi ini (start 1000, ±40, kalibrasi 2, feed aktivitas, kalkulator, kuota hilang).
- Verifikasi: `npm run test:unit` 120/120, `npm run test:rating` lulus, `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses. Commit `a82c885` sudah di `origin/main` dan terverifikasi live di https://matchpoin.web.id (tier 0-1099/1100-1599/1600-1999/2000+, "Tidak ada batas" peserta, feed aktivitas tampil).
- **Status migrasi (diverifikasi 2026-11-26):** `00041_mpr_rating.sql` dan `00042_league_classes_from_rating.sql` SUDAH diterapkan di Supabase. Bukti: view `public_players` mengekspos `show_rating` dan pemain 0 match tampil MPR 1000; liga `womens_doubles_intermediate` sudah digabung ke `womens_doubles` dengan `is_league = false` dan `status = cancelled`. `00040_pending_does_not_block.sql` belum diuji ulang tetapi aman dijalankan (idempoten).
## Perbaikan pendaftaran, WhatsApp, dan pratinjau foto (2026-11-25)

- **Tombol submit pendaftaran turnamen mati** (single maupun ganda). Penyebabnya: checkbox persetujuan PORDA/PORPROV/PON ada di kartu kategori, sementara `openRegistration()` me-reset `eligibilityConfirmed = false` tepat setelah modal dibuka dan modal tidak punya checkbox sendiri. Akibatnya tombol `Kirim Pendaftaran` selalu `disabled`. Perbaikan: checkbox dipindah ke dalam modal, kartu kategori sekarang hanya menampilkan teks syarat.
- **Pratinjau foto bukti kosong.** `getPublicUrl()` Supabase menghasilkan URL dengan garis miring ganda (`https://proyek.supabase.co//storage/...`). Browser tetap bisa memuatnya, tetapi optimizer gambar Next.js menolak dengan `400 INVALID_IMAGE_OPTIMIZE_REQUEST`. Perbaikan: `src/lib/utils/image-url-core.mjs` (`normalizeImageUrl`) dipakai saat menyimpan URL baru dan saat merender URL lama, sehingga foto yang sudah terlanjur tersimpan ikut tampil.
- **Registrasi liga wajib nomor WhatsApp.** `parseRegistrationPayload` menolak payload tanpa nomor yang sah; nomor dinormalkan ke `628xxxxxxxxx` dan disimpan ke `public.users.phone` lewat service role. Kedua formulir (`/league` dan `/tournaments`) punya kolom input yang otomatis terisi dari profil. Nomor rumah (`021...`) sengaja ditolak karena bukan WhatsApp.
- **Join otomatis grup WhatsApp liga** `https://chat.whatsapp.com/Lea6qDW5yuNAU5YruHALTV`. Tautan dibuka di tab baru tepat setelah pendaftaran berhasil (`window.open` di dalam handler klik agar tidak diblokir popup blocker), dan langkah sukses menampilkan tombol grup sebagai cadangan.
- **Tombol floating "Chat Admin"** di kanan bawah semua halaman (`src/components/layout/whatsapp-float.tsx`) menuju `wa.me/625128066022`. Nomor admin divalidasi dengan aturan longgar (`normalizeWhatsappContact`) karena bukan nomor seluler `8xx`.
- **Notifikasi WhatsApp ke lawan saat host menantang.** `notifyChallengedOpponents()` di `match-service.ts` mengirim pesan berisi nama host, jadwal, lapangan, dan tautan match. Gateway dikonfigurasi lewat `WHATSAPP_API_URL`, `WHATSAPP_API_TOKEN`, `WHATSAPP_API_STYLE` (`form` untuk Fonnte, `json` untuk Wablas). **Tanpa env tersebut pengiriman dilewati tanpa error** dan pembuatan match tetap berhasil — WhatsApp hanya pelengkap, bukan syarat.
- Uji baru `scripts/unit/whatsapp.test.mjs` (15 uji) mengunci normalisasi nomor, isi pesan, kewajiban nomor di registrasi, tombol submit yang tidak lagi mati, normalisasi URL foto, tombol floating, dan jalur notifikasi.
- Uji kuota yang sudah usang diperbarui: `scripts/mysql/competition-registration.test.mjs` dan `scripts/supabase/registration.test.mjs` kini memastikan pendaftaran **tidak** lagi ditolak saat peserta mencapai 24.
- Verifikasi: `npm run test:unit` 135/135, `test:mysql-registration` 16/16, `test:supabase-registration` 12/12, `test:supabase-league` 6/6, `test:mysql-roster` 16/16, `test:supabase-open-match` 7/7, `test:supabase-match-card` 4/4, `test:supabase-admin` 12/12, `test:supabase-storage` 7/7, `test:supabase-chat` 5/5, `npm run test:rating` lulus, `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses. Server produksi lokal: `/`, `/league`, `/tournaments`, `/matches` semuanya 200; tombol floating `wa.me/625128066022` tampil; kedua bundel formulir memuat kolom "No. WhatsApp"; URL foto lama yang dinormalkan lolos optimizer (200).
- Catatan: `npm run test:mysql-workflows` gagal dengan `ERR_REQUIRE_ESM` (impor `mpr-core.mjs` dari `rating-engine.ts`) — **sudah gagal sebelum perubahan ini**, bukan regresi.

## Lokasi bawaan, nomor admin, dan bug simpan profil (2026-11-26)

- Lokasi bawaan **Sulawesi Selatan / Kota Makassar** lewat `src/lib/constants/location.ts` (`DEFAULT_PROVINCE`, `DEFAULT_CITY_NAME`, `findDefaultCity`). Kota dicocokkan dari nama, bukan UUID, karena id kota berbeda antar environment. Dipakai di form edit profil, filter `/players` dan `/leaderboard`, serta form buat pertandingan; pengguna tetap bisa memilih lokasi lain dan tombol reset tidak langsung tertimpa.
- Nomor tombol "Chat Admin" menjadi **6285128066022** (`ADMIN_WHATSAPP_NUMBER`), sehingga tautannya `https://wa.me/6285128066022`.
- Bug "Data profil tidak valid" saat menyimpan edit profil: form tidak lagi mengirim `selfAssessedLevel` (fitur penilaian level sendiri dihapus), tetapi `parseProfileInput` mewajibkannya sebagai string, sehingga setiap simpan ditolak. Route kini memperlakukan field itu opsional dan `updateProfile` mempertahankan level tersimpan alih-alih mengosongkannya.
- Verifikasi: PUT `/api/profile` tanpa `selfAssessedLevel` untuk akun `rekemondasiguesthouse@gmail.com` mengembalikan 200 dan level tersimpan tetap; payload dengan gender tidak valid tetap 400. Playwright: `/players`, `/leaderboard`, `/matches/new`, `/profile/edit` semuanya menampilkan Sulawesi Selatan + Makassar sebagai nilai awal. `npx tsc --noEmit` dan `npm run lint` bersih.

## Gender bebas di pertandingan umum, liga anti-rematch, dan batal permohonan slot (2026-11-26)

- **Pertandingan umum bebas gender.** `assertCategoryGender` di `src/lib/services/match-service.ts` kini hanya dipanggil di dalam blok `if (tournamentId)`. Di luar turnamen host bebas menyusun pemain, termasuk cewek vs cowok. Kategori tunggal/ganda putra–putri tetap tersedia sebagai pilihan format, tetapi tidak lagi memaksa jenis kelamin peserta. Filter pemain di `create-match-form.tsx` (`isGenderCompatible`) dihapus agar daftar lawan/partner tidak lagi kosong untuk pemain yang profilnya belum mengisi gender. Aturan gender di turnamen/liga (termasuk ganda campuran 1 putra + 1 putri) **tidak berubah**.
- **Liga: satu pasangan hanya bertemu 1x.** `assertNewLeaguePairing()` dijalankan saat jadwal liga dibuat: seluruh pertandingan pada `tournament_id` yang sama (kecuali `cancelled`) dibaca, setiap pasangan pemain dari dua sisi berbeda dicatat, dan jadwal duplikat ditolak dengan pesan yang menyebut nama kedua pemain. Ini menutup duplikat sejak penjadwalan, bukan setelah hasil masuk. Daftar dibaca lewat service role bila tersedia karena jadwal liga bersifat privat (RLS dapat menyembunyikan jadwal admin lain).
- **Pengaman di database.** `supabase/migrations/00043_league_no_rematch.sql` menambah fungsi `league_side()`/`assert_league_single_pairing()` dan trigger `trg_assert_league_single_pairing` (`AFTER INSERT` pada `match_participants`). Trigger hanya aktif untuk baris yang punya `tournament_id`, mengabaikan pertandingan `cancelled`, dan melempar pesan "maksimal 1x" yang diteruskan apa adanya oleh `createOpenMatch`. Idempoten (`DROP TRIGGER IF EXISTS` + `CREATE OR REPLACE`). **Status: BELUM diterapkan di Supabase** — diverifikasi via REST, `public.league_side` masih 404/PGRST202.
- **Batalkan permohonan slot (pemohon).** `cancelJoinRequest()` mengubah baris `match_participants` milik pemohon dari `pending` menjadi `cancelled`; tidak ada baris yang dihapus sehingga riwayat tetap ada. Endpoint baru `POST /api/matches/[id]/cancel-request` (alias `/api/mysql/...`) mengembalikan 401 untuk tamu dan 400 bila status bukan `pending`. Tombol **Batalkan** muncul di kartu "Aksi" hanya saat `viewer.isPending`, di samping pesan "menunggu persetujuan Host". Alur `accept`/`reject` milik host tidak disentuh — keduanya tetap hanya memproses baris `pending`, dan karena status sudah `cancelled`, permohonan otomatis hilang dari daftar host. Status `cancelled` juga dikeluarkan dari `getMyMatches`, `match-activity-service`, dan `match-history-service` agar tidak terbaca sebagai peserta.
- Uji baru `scripts/unit/match-gender-league-cancel.test.mjs` (7 uji) mengunci: gender hanya divalidasi saat ada turnamen, form tidak memfilter gender, liga menolak pasangan duplikat, migrasi 00043 idempoten, pembatalan oleh pemohon, dan alur approve/reject yang tidak berubah. Uji E2E baru `tests/e2e/cancel-request.spec.ts` (2 uji): pemohon membatalkan permohonan → status `cancelled` di database, daftar host kosong, pemohon bisa mengajukan lagi; host tidak melihat tombol Batalkan.
- Uji usang diperbarui karena fitur self rating dihapus: `scripts/unit/starting-rating.test.mjs` (form tidak lagi mengirim `starting_level`, halaman kategori tidak menawarkan level) dan `scripts/unit/auth-flows.test.mjs` (callback OAuth tidak lagi memanggil `needsStartingRating`). Sebelumnya 4 uji ini merah karena kode sudah berubah tetapi uji belum.
- Verifikasi: `npm run test:unit` **146/146**, `test:supabase-open-match` 7/7, `test:supabase-match-card` 4/4, `test:supabase-admin` 12/12, `test:supabase-league` 6/6, `test:mysql-roster` 16/16, `npm run test:rating` lulus, `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses (rute `cancel-request` dan alias mysql-nya terdaftar). Verifikasi live: skenario pembatalan permohonan diuji langsung ke Supabase dengan dua akun uji — `pending` → `cancelled`, daftar host kosong, dan upaya mengubah baris host oleh pemohon ditolak RLS (0 baris). `npx playwright test tests/e2e/cancel-request.spec.ts` 2/2 lulus.
## Fitur chat sederhana per pertandingan (2026-11-26)

- **Backend chat sudah ada sejak dulu, UI-nya belum.** Tabel `conversations`, `conversation_members`, dan `messages` beserta RLS-nya sudah diterapkan sejak migrasi `00010_player_chat.sql` dan `00015_fix_chat_rls_recursion.sql`, termasuk RPC `get_or_create_dm` dan `mark_conversation_read` serta trigger yang menjaga `last_message_at`/`last_message_preview`. Tidak ada satu pun file di `src/` yang memakainya sebelum perubahan ini.
- **Chat grup pertandingan (semua peserta).** `supabase/migrations/00044_match_chat.sql` menambah: index unik satu percakapan per pertandingan (`ux_conversations_match_group`), `match_chat_user_ids()` (peserta aktif = host atau baris `confirmed`, `left_at IS NULL`), RPC `get_or_create_match_chat()` (idempoten, menolak non-peserta), dan RPC `sync_match_chat_members()` (menyusulkan anggota tanpa membuat percakapan kosong). **Status: BELUM diterapkan di Supabase** — diverifikasi via REST, `get_or_create_match_chat` dan `sync_match_chat_members` masih PGRST202.
- **Aplikasi tetap jalan sebelum 00044 dijalankan.** `src/lib/services/chat-service.ts` memakai RPC bila ada, lalu jatuh ke jalur cadangan berbasis tabel yang sudah ada. Catatan penting yang ditemukan saat verifikasi live: `INSERT` percakapan oleh pemain **berhasil**, tetapi `RETURNING` gagal karena policy SELECT `conversations` menuntut keanggotaan dan pembuatnya belum terdaftar — jadi jalur cadangan membuat percakapan lewat service role (setelah keanggotaan pemanggil diverifikasi) dan membaca pesan tetap lewat client ber-RLS.
- **Chat pribadi host ↔ penantang.** Tombol **Chat Host** di halaman pertandingan memanggil RPC `get_or_create_dm` (00010) sehingga penantang yang belum diterima pun bisa bertanya sebelum mengajukan slot. Peserta yang baru diterima otomatis masuk chat grup lewat `syncMatchChatMembers()` yang dipanggil di `acceptParticipantRequest` (`match-service.ts`) dan `respondToInvite` (`invite-service.ts`) — best effort, kegagalan chat tidak membatalkan penerimaan.
- **UI.** Halaman `/chat` menampilkan daftar percakapan (judul pertandingan, badge Pertandingan/Pribadi, dan pesan terbaru dari `last_message_preview`), halaman `/chat/[conversationId]` menampilkan isi pesan dengan nama pengirim, pemisah tanggal, kolom kirim, dan daftar peserta. Titik masuk: tombol **Chat Semua Peserta** dan **Chat Host** di kartu Aksi halaman pertandingan, plus tautan **Chat** di navbar dan `/chat` ditambahkan ke `PRIMARY_PROTECTED_PREFIXES`. Sesuai permintaan, **tidak ada notifikasi chat dan tidak ada kirim gambar**.
- Uji baru `scripts/unit/match-chat.test.mjs` (10 uji) mengunci idempotensi migrasi 00044, gating peserta, larangan duplikasi percakapan, sinkronisasi anggota, pembacaan pesan via client ber-RLS, dan titik masuk UI. Uji E2E `tests/e2e/match-chat.spec.ts` (2 uji, lulus live): host membuka chat grup → kirim pesan → peserta lain melihatnya di `/chat` dan membalas → `last_message_preview` terbarui; serta pemain di luar pertandingan ditolak (`400`) saat membuka chat grup dan `404` saat membaca percakapan tersebut.
- Verifikasi: `npm run test:unit` **156/156**, `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses (rute `/chat`, `/chat/[conversationId]`, `/api/chat`, `/api/chat/[conversationId]/messages` terdaftar), `npx playwright test tests/e2e/match-chat.spec.ts` 2/2 lulus.
- **Perlu dijalankan manual:** `supabase/migrations/00043_league_no_rematch.sql` dan `00044_match_chat.sql` di Supabase SQL Editor. Keduanya idempoten dan tidak menghapus data.

## Shortcut pilih lawan dari leaderboard turnamen (2026-11-26)

- Peserta liga yang **sudah diterima** (status accepted/confirmed) kini melihat kolom **Lawan** di leaderboard turnamen (src/components/tournaments/tournament-leaderboard.tsx). Baris sendiri ditandai "Tim Anda"; baris lain punya tombol **Pilih Lawan** yang langsung membuka form pertandingan dengan lawan tersebut sudah terpilih.
- Daftar peserta diambil dari endpoint yang sama (`/api/leagues/[category]`, sudah difilter accepted/confirmed), sehingga pemohon pending/rejected tidak melihat kolom maupun tombol ini. Kolom hanya dirender bila penonton punya entry di kategori yang sedang dibuka, jadi tampilan leaderboard untuk pengunjung lain tidak berubah.
- Mode tunggal/ganda mengikuti kategori liga: tautan membawa `category` dan `/matches/new` meneruskannya sebagai `initialCategory` ke `CreateMatchForm`, sehingga tab Double Man membuka form ganda (dan Single Man membuka form tunggal) dengan lawan sudah terpilih.
- Verifikasi: unit `npm run test:unit` 159/159 (termasuk `scripts/unit/leaderboard-challenge-shortcut.test.mjs`), `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses. Playwright dengan API liga di-mock: peserta accepted melihat 1 header Lawan, 1 "Tim Anda", tautan `/matches/new?invite=...&category=mens_singles` dan `...category=mens_doubles`; pengunjung tamu/pending tidak melihat kolom atau tombol; form dengan `category=mens_doubles` tampil mode ganda ("Ganda Putra" terpilih).

## Hapus kategori liga Double Mix (2026-11-26)

- Liga IKA17 kini **tiga kategori**: Single Man, Double Man, Double Woman. `mixed_doubles` dihapus dari `IKA17_CATEGORIES` (`src/lib/tournaments/ika17-core.mjs`) dan dari tipe `TournamentCategory` (`ika17.ts`, `ika17-core.d.mts`). Format ganda campuran **tetap tersedia untuk pertandingan umum** di luar turnamen (`MATCH_CATEGORY_LABELS` tidak berubah).
- UI: `/tournaments` dan `/league` hanya menyebut tiga kategori; catatan "wajib 1 putra + 1 putri" untuk liga dihapus, filter partner tinggal aturan putra/putri. `/api/leagues/[category]` menolak `mixed_doubles` karena daftar kategori diturunkan dari sumber yang sama.
- Validasi pendaftaran: `evaluateLeagueRegistration` menolak kategori di luar tiga kategori liga dengan pesan "Kategori liga tidak valid." sehingga baris liga lama tidak bisa didaftari.
- Migrasi baru `supabase/migrations/00045_remove_mixed_doubles_league.sql`: menonaktifkan liga Double Mix (`is_league = false`, `status = 'cancelled'`, metadata `removed_category`), menyusun ulang constraint kategori turnamen menjadi tiga nilai, dan menulis ulang `register_for_competition` tanpa validasi level maupun kategori campuran. **Belum diterapkan ke Supabase.**
- Perbaikan 00045 setelah gagal 23514: langkah 1 kini juga mengosongkan `category` (bukan hanya `is_league`) untuk semua nilai di luar tiga kategori, menyimpan nilai aslinya di `metadata.removed_category`, dan menjalankan `ALTER COLUMN category DROP NOT NULL` sebagai pengaman. Baris lama Double Mix di Supabase (`4f4cfbd6`, `registration_open`) adalah satu-satunya pelanggar; setelah langkah 1 nilainya NULL sehingga constraint baru bisa dipasang.
- Verifikasi: `npm run test:unit` 160/160, `test:mysql-registration` 16/16, `test:supabase-registration` 12/12, `npx tsc --noEmit` bersih, `npm run lint` bersih. `npm run build` tidak dijalankan karena dev server di port 3000 memegang `.next` (EPERM pada `.next/trace`).

## Perbaikan tampilan liga & turnamen (2026-11-27)

- **Halaman /league kosong padahal liga terisi.** Penyebab: halaman publik membaca `tournament_participants` dan `league_standings` langsung dari browser, sedangkan RLS (`00021`) hanya mengizinkan pemain melihat barisnya sendiri — hasilnya selalu 0 peserta. Sekarang halaman memakai `/api/leagues/[category]` (server, service role) sehingga daftar peserta dan klasemen tampil.
- **Status liga berbahasa Indonesia.** `registration_open` tidak lagi dicetak mentah dengan `capitalize`; ditambahkan `leagueStatusLabel` (Pendaftaran dibuka/ditutup, Sedang berlangsung, Selesai, Dibatalkan, Akan datang).
- **Tanggal diformat.** `formatLeagueDate` mengubah `2027-01-01` menjadi `1 Jan 2027`; periode pendaftaran tidak lagi menampilkan "15 Nov 2026" yang salah (sekarang 1–31 Des 2026 sesuai `IKA17_REGISTRATION_OPEN`/`DEADLINE`).
- **Nomor klasemen tidak melompat.** Nomor urut dihitung ulang setelah filter lokasi (sebelumnya 3, 4, 6, 8 karena memakai `rank` global).
- **Lokasi bawaan di filter liga.** Filter provinsi/kota otomatis Sulawesi Selatan + Makassar sekali setelah peserta termuat, dan tombol "Reset Filter Lokasi" tetap berfungsi.
- **Tombol daftar liga dinonaktifkan** di luar periode pendaftaran, dengan label tanggal buka; badge status menampilkan "Dibuka 1 Des 2026" alih-alih "Belum Dibuka" yang ambigu.
- **Kartu kategori turnamen** kini berlabel "Belum dibuka" + tombol "Dibuka 1 Desember 2026" sebelum periode pendaftaran (sebelumnya "Dibuka" padahal belum bisa daftar), dan tamu melihat tanggal buka, bukan "Masuk untuk Mendaftar".
- **Mojibake** `â‰¤` pada teks bantuan unggah foto profil diperbaiki menjadi `≤`.
- Verifikasi: unit `npm run test:unit` 165/165 (termasuk `scripts/unit/league-display.test.mjs`), `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses, dan screenshot Playwright desktop (1280) + mobile (390) untuk `/tournaments` dan `/league` menunjukkan peserta, klasemen, dan status yang benar.

## Migrasi phase 1–5 diterapkan ke Supabase live + akun host (2026-11-27)
- `00047_phase1_roles_rbac_communities.sql`, `00048a_phase4_status_values.sql`, `00048b_phase4_dispute_auto_confirm_audit.sql`, dan `00049_phase5_referral_and_community_ranking.sql` dijalankan berurutan lewat Management API. Snapshot tabel terdampak (roles, user_roles, communities, matches, match_results, audit_logs, dll.) disimpan di `backups/supabase-apply-<timestamp>/`.
- `00047` ditambah blok kompatibilitas untuk dua objek legacy di DB live: `audit_logs` lama (`user_id`, enum `audit_action`, `resource_type NOT NULL`) dinormalisasi ke bentuk phase 1, dan `communities.slug` tidak lagi `NOT NULL` agar form host bisa membuat komunitas tanpa slug.
- Akun host `admin.komunitas1@gmail.com`–`admin.komunitas5@gmail.com` dibuat dan diberi role `host`; `matchpoin.id@gmail.com` diberi `super_admin`. Login, `get_user_roles`, dan pembuatan komunitas lewat RLS host sudah diuji (komunitas uji dihapus kembali).
- Verifikasi: role `host` ada, kolom `matches.community_id`/`confirm_deadline` ada, tabel `disputes` + `community_referrals` ada, enum `match_status` memuat `pending/confirmed/rejected`, dan trigger `on_auth_user_created_role`/`on_auth_user_created_referral` aktif.

## Liga Tennis Season 1 Makassar + kualifikasi Host Komunitas (2026-11-28)
- Nama turnamen di seluruh UI, footer, admin, WhatsApp, dan data live diganti menjadi **Liga Tennis Season 1 Makassar**; tidak ada lagi teks `IKA17` di `src/`.
- Modul turnamen dinetralkan: `src/lib/tournaments/league-core.mjs`, `league.ts`, dan `league-core.d.mts` (sebelumnya bernama `ika17-*`). Konstanta menjadi `LEAGUE_*` dan helper menjadi `leagueCategory`/`leagueClassOfRating`/`leagueTeamRating`.
- Aturan lolos diubah: **8 besar setiap kategori** (bukan 8 besar Beginner + 8 besar Intermediate) dan tanpa syarat minimal 17 pertandingan.
- Klasemen kualifikasi kini dihitung dari pertandingan yang dicatat Host Komunitas (`matches.community_id IS NOT NULL`) dengan hasil `confirmed`, melalui `src/lib/tournaments/qualification-core.mjs`. Hanya peserta yang terdaftar di kategori tersebut yang dihitung; ganda memakai pasangan yang berbagi `entry_id`.
- Peringkat: kemenangan, selisih game, game dimenangkan, lalu jumlah pertandingan. MPR tetap ditampilkan sebagai informasi.
- `00050_rename_league_season1_makassar.sql` diterapkan ke Supabase live: `league_name`, `league_key`, `season`, dan nama turnamen diperbarui; baris Double Mix dinonaktifkan (`is_league = false`, `status = 'cancelled'`).
- Verifikasi: `npm run test:unit` 193/193 (termasuk `scripts/unit/qualification.test.mjs`), `npx tsc --noEmit` bersih, `npm run lint` bersih, dan `/tournaments` + `/league` tidak lagi memuat teks `IKA17`.
## Komunitas & Liga + Leaderboard Kualifikasi (2026-11-28)
- Halaman `/tournaments` kini menjadi landing **Komunitas & Liga**: badge **ROAD to Main Event**, judul **LIGA TENNIS KOMUNITAS / SEASON 1 - MAKASSAR**, dan deskripsi "Pemain yang berhak mengikuti turnamen MAIN EVENT adalah yang aktif bermain ranked match di komunitas".
- Kartu pendaftaran, jumlah peserta diterima, dan leaderboard dihapus dari `/tournaments`. Halaman hanya memuat Road to Main Event, tiga kategori, periode kualifikasi, dan ketentuan.
- Main Event ditulis **"Akan diumumkan nanti"** dengan estimasi **3 - 4 April 2027**. Syarat minimal 17 pertandingan dan baris kuota "Tidak ada batas jumlah peserta" dihapus.
- Judul ketentuan menjadi **Ketentuan Liga Tennis Season 1**. Baris "Kategori liga: Single Man, Double Man, Double Woman" dihapus dari ketentuan (kategori tetap tampil sebagai kartu informasi).
- Leaderboard turnamen diganti menjadi **Leaderboard Kualifikasi Liga** dan hanya dirender di `/leaderboard`. Komponen baru `src/components/tournaments/league-qualification-leaderboard.tsx` menggabungkan tiga kategori dan memakai filter **Beginner / Intermediate / Advanced** (tanpa filter Single/Double).
- Aturan lolos final: **8 besar Beginner + 8 besar Intermediate setiap kategori**. Helper `selectQualificationSlots` di `qualification-core.mjs` memilih slot per kelas per kategori; Advanced (MPR 1600+) hanya informasi.
- Navbar dan footer memakai label **Komunitas & Liga**. Copy `/league` ikut diselaraskan ke 8 besar Beginner + 8 besar Intermediate.
- Verifikasi: `npm run test:unit` 193/193, `npx tsc --noEmit` bersih, `npm run lint` bersih, `/tournaments` dan `/leaderboard` HTTP 200 dengan teks baru.
## Mexicano, Catat Hasil, dan pensiun skala UTR/DTR (2026-11-28)
- `/host/matches/new` kini berupa hub dengan tiga kartu: **Ajukan Slot**, **Mexicano**, dan **Catat Hasil**. Tidak ada lagi pilihan "Cari Lawan" untuk host.
- Halaman baru `/host/matches/mexicano` memakai `MexicanoScheduler` (`src/components/matches/mexicano-scheduler.tsx`). Roster hanya bisa diisi dari akun terdaftar MATCHPOIN (gabungan `getPublicPlayers`, anggota komunitas host, dan host sendiri); pencarian hanya memfilter daftar, tidak ada input nama bebas.
- Sistem Mexicano tidak diubah: `src/lib/matches/mexicano-core.mjs` tetap memasangkan pemain terkuat dengan terlemah, merotasi tier, dan menyeimbangkan jumlah bermain. Yang berubah hanya permukaan UI dan penyimpanan hasil.
- Hitungan memakai **total match**, bukan ronde atau lapangan: kontrol **Jumlah Match**, tombol **Tambah Match** (bukan "Tambah Ronde"), `Total N match. Maksimal 12 match untuk N pemain`, dan ringkasan keadilan jumlah bermain. Batas maksimal diturunkan dari `maxMatchesForRoster` (12 x match per ronde).
- Tombol **Generate Jadwal** dan **Buat Ulang** digabung menjadi satu aksi **Buat Ulang Jadwal** setelah jadwal ada. Mengganti pemain lewat dropdown per slot memicu `regenerateAfterSwap`, sehingga sisa jadwal dibuat ulang dan jumlah bermain tetap seimbang.
- Setiap match punya input **Skor Tim A/B** dan tombol **Simpan Skor** sendiri. Validasi klien: race to 8, pemenang wajib mencapai 8, dan skor tidak boleh seri. Setelah tersimpan, kartu menampilkan **Tersimpan / Menunggu konfirmasi pemain** beserta tautan ke detail pertandingan.
- Idempotensi: pengiriman memakai `source=mexicano` dan `sourceId` stabil per sesi+match+tim, sehingga submit ganda menghasilkan `409` "Skor match Mexicano ini sudah dicatat." dan tidak membuat baris baru. Roster, jadwal, kategori skor, dan draf skor disimpan di `localStorage` (`matchpoin.mexicano.v2`).
- `src/lib/services/host-record-service.ts` menerima `source`/`sourceId`: mode `mexicano` memvalidasi pemain dari seluruh akun MATCHPOIN dan mengizinkan rematch, sedangkan `manual` tetap memakai validasi anggota komunitas host. Route `/api/host/matches` meneruskan kedua field tersebut.
- `/host/matches/record` menjadi form **Catat Hasil** (tanggal, kategori, susunan tim, skor race to 8, foto bukti opsional).
- Skala rating lama dipensiunkan: `supabase/migrations/00051_retire_legacy_decimal_rating.sql` menghapus `dtr_convert_legacy_rating`, menormalkan sisa rating ≤ 10 menjadi MPR 1000, dan menetapkan default/komentar kolom MPR. Tidak ada lagi konversi UTR/DTR 3.9/4.1 di `src/`.
- Label kategori rating diseragamkan lewat `mprCategoryLabel` di dashboard, profil, dan detail pemain; ambang lama 1500/2500 dihapus. Tagline produk menjadi **Track Your Rating and Improve.** (README, metadata layout, landing, footer) dan skala ditulis 0–2000+.
- `supabase/migrations/00052_mexicano_source_idempotency.sql` menambah `matches.source`/`matches.source_id` dan unique index `idx_matches_source_id`. Kedua migrasi (00051, 00052) sudah diterapkan ke Supabase live.
- Pemain kini boleh membuat pertandingan sendiri lewat `POST /api/matches/create` (gate host-only dihapus); pencatatan walkover dan hasil tetap khusus host. `scripts/unit/phase6-workflow.test.mjs` disesuaikan.
- Verifikasi: `npm run test:unit` **211/211**, `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses. Uji browser live: hub menampilkan tiga kartu, roster Mexicano hanya berisi akun terdaftar, `Jumlah Match` 6 + `Tambah Match` menjadi 7 match, tombol `Buat Ulang Jadwal`, skor 7–6 ditolak ("Format Race to 8"), skor 8–6 tersimpan sebagai `source=mexicano` dengan 4 peserta, dan submit ulang `sourceId` yang sama menghasilkan `409` (baris uji dihapus kembali). DB live: `source_cols=2`, `legacy_fn=0`, `low_ratings=0`.

## Peringkat kualifikasi dari rating + perbaikan daftar anggota komunitas (2026-11-28)
- Klasemen kualifikasi kini diurutkan oleh **MPR** (ganda memakai rata-rata MPR kedua pemain). Kemenangan, selisih game, lalu game dimenangkan hanya menjadi penentu bila MPR sama. `buildQualificationStandings` menerima `rating` per peserta (atau map `ratings`) dan mengembalikan `rating` pada setiap baris.
- Teks ketentuan di `/tournaments`, catatan leaderboard kualifikasi, dan dokumen liga diselaraskan: "Peringkat ditentukan oleh MatchPoin Rating (MPR) tertinggi."
- Perbaikan **Daftarkan Pemain** di `/host`: RLS tabel `users` di database live menyembunyikan baris pemain lain dari sesi host, sehingga pengecekan keberadaan pemain selalu null dan muncul "Pemain tidak ditemukan." Pengecekan sekarang memakai service role (setelah kepemilikan komunitas diverifikasi) dan foreign key `23503` dipetakan ke pesan yang sama. Validasi id juga menerima UUID v1-v8.
- Verifikasi: unit test kualifikasi + tsc. Uji langsung dengan sesi host: `users` select mengembalikan kosong, insert `community_members` berhasil (baris uji dihapus kembali).

## Perbaikan Mexicano: hub bersih, distribusi merata, submit massal (2026-11-28)
- `/host/matches/new` kini hanya menampilkan dua kartu: **Mexicano** dan **Catat Hasil**. Kartu **Ajukan Slot** dihapus.
- Bug distribusi Mexicano (9 pemain / 5 match menghasilkan 1x vs 3x) diperbaiki lewat `generateSchedule` di `mexicano-core.mjs`. Setiap ronde kini tahu sisa match yang dibutuhkan dan hanya menurunkan pemain dengan jumlah bermain terendah, sehingga selisih bermain maksimal 1 match untuk semua kombinasi roster/mode/jumlah match. `regenerateAfterSwap` memakai generator yang sama agar total match dan keadilan tetap terjaga.
- Halaman Mexicano dirapikan: pemilih jumlah match dengan tombol -/+, kartu per match dengan blok Tim A/Tim B, dan bagian **Catat Hasil** berisi tombol **Tambah Match** serta **Simpan Semua** sehingga semua skor bisa dikirim dengan satu klik. Simpan per match tetap tersedia.
- Verifikasi: `npm run test:unit` **223/223** (termasuk uji parametrik 2-17 pemain dan 1-42 match untuk tunggal/ganda), `npx tsc --noEmit` bersih, `npm run lint` bersih, dan `npm run build` sukses (dev server dihentikan sementara agar `.next` tidak terkunci, lalu dijalankan kembali).

## Registrasi wajib WhatsApp + referral host (2026-11-28)
- Formulir `/register` kini mewajibkan **Nomor WhatsApp** yang aktif. Nomor dinormalkan ke format `628...` lewat `normalizeWhatsappNumber` sebelum dikirim ke Supabase.
- `supabase/migrations/00053_registration_whatsapp_and_referrer.sql` memperbarui `handle_new_user` agar menyimpan `whatsapp_number` dari metadata signup ke `public.users.phone`. Jalur OAuth baru diarahkan ke `/profile/edit?required=phone` untuk melengkapi nomor.
- Referral host dicatat eksplisit: `community_referrals.referrer_id` menyimpan user host pemilik tautan (di-backfill dari `communities.admin_id`). Kode referral juga diteruskan melalui callback OAuth sehingga pendaftaran Google tetap tercatat.
- Tautan referral di `/host` menampilkan URL lengkap, memakai domain produksi (`NEXT_PUBLIC_APP_URL`, dengan proteksi bila env masih `localhost`), serta menyediakan tombol salin dan bagikan WhatsApp.
- Halaman **Super Admin → Referral Host** (`/admin/referral`) menampilkan pemain, nomor WhatsApp, host/komunitas, kode referral, dan tanggal pendaftaran. Menu hanya muncul untuk role `super_admin`.
- Verifikasi: `npm run test:unit` **226/226**, `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses. Migrasi `00053` perlu dijalankan di Supabase live sebelum deploy agar nomor WhatsApp dan `referrer_id` tersimpan.

### Hasil cek ulang alur registrasi (2026-11-28)
- Supabase live: `mailer_autoconfirm=false` (verifikasi email wajib), `disable_signup=false`, provider `google` aktif. Karena itu `signUp` tidak mengembalikan sesi, sehingga jalur cadangan di halaman daftar tidak berjalan; semua penyimpanan harus lewat trigger/callback.
- Uji trigger langsung di live: pendaftaran dengan metadata `referral_code` **membuat baris `community_referrals` dan `community_members`** dengan benar. Namun `community_referrals.referrer_id` **belum ada** dan `users.phone` tetap `null`, artinya migrasi `00053` belum diterapkan di live.
- Mitigasi aplikasi tanpa menunggu migrasi: nomor WhatsApp disalin dari metadata saat **login** (`syncSignupWhatsapp`) dan saat **callback verifikasi email/OAuth**. Keduanya sudah diuji terhadap RLS live (update `users.phone` milik sendiri berhasil, `200`).
- `signUp` kini mengirim `emailRedirectTo` ke `/auth/callback?next=/dashboard`, jadi tautan verifikasi tidak bergantung pada Site URL Supabase. Wajib pastikan `https://<domain>/auth/callback` terdaftar di **Authentication → URL Configuration → Redirect URLs**.
- Callback juga mencatat referral dari metadata `referral_code` bila parameter `ref` tidak ada, sehingga pendaftaran email yang diverifikasi belakangan tetap tercatat.
- Catatan domain: `matchpoin.web.id` tidak dapat di-resolve (DNS `SERVFAIL`) dari mesin pengembangan, jadi verifikasi browser langsung ke domain produksi belum bisa dilakukan; verifikasi dilakukan terhadap backend Supabase live dan build lokal.
- Tindakan yang masih diperlukan: jalankan `supabase/migrations/00053_registration_whatsapp_and_referrer.sql` di Supabase SQL Editor (idempoten) agar `users.phone` terisi saat signup dan `referrer_id` menyimpan host secara eksplisit. Tanpa migrasi ini, host tetap terbaca dari `community_id → communities.admin_id` (halaman Super Admin sudah memakai fallback tersebut).

## Phase 3 — Join Flow, Persetujuan Host & Logo Komunitas (2026-11-29)

### PART 1 — Alur bergabung & persetujuan host
- Tombol komunitas mengikuti status keanggotaan pemain: **Ajukan Bergabung** (belum ada), **Menunggu Persetujuan + Batalkan** (`pending`), **Anggota + Keluar** (`approved`), dan **Ditolak + Ajukan Ulang** (`rejected`). Komponen `src/components/community/community-membership-actions.tsx` dipakai di `/communities/[id]`.
- Pengunjung yang belum login diarahkan ke `/login?next=/communities/[id]` lalu kembali ke komunitas yang sama setelah berhasil masuk. Tidak ada batas jumlah komunitas yang bisa diikuti seorang pemain.
- Bagian **Komunitas Saya** tampil di `/dashboard` dan `/profile`, memuat logo, status keanggotaan (Anggota/Menunggu/Ditolak), peran host, dan tautan ke detail komunitas.
- Host mengelola lewat **Kelola Komunitas** di `/host`: daftar permohonan `pending` (`community-join-requests.tsx`), tombol **Terima**/**Tolak** dengan konfirmasi, daftar anggota (`community-member-manager.tsx`) dengan **Keluarkan** (konfirmasi), serta form ubah nama/deskripsi (`community-settings-form.tsx`).
- Badge jumlah permohonan menunggu tampil di kartu host (`/dashboard`) dan halaman `/host`. Kontrol persetujuan/penendangan hanya dirender untuk host pemilik komunitas; server tetap memeriksa ulang lewat `requireApiRole("host")` + `ownedCommunity()`.
- Tidak ada permohonan ganda: `community_members` memakai `UNIQUE (community_id, user_id)`, dan `requestJoinCommunity` menghapus baris `rejected` lalu menyisipkan ulang sebagai `pending` saat pemain mengajukan ulang.
- Notifikasi memakai sistem yang sudah ada: notifikasi dalam aplikasi (`notification-service.ts`) untuk host saat ada permohonan baru dan untuk pemain saat keputusan diambil, ditambah WhatsApp lewat gateway `WHATSAPP_API_URL`/`WHATSAPP_API_TOKEN` (`notifyCommunityJoinRequestViaWhatsapp`, `notifyCommunityJoinDecisionViaWhatsapp`). Bila gateway belum dikonfigurasi, pengiriman dilewati tanpa menggagalkan aksi utama.
- `supabase/migrations/00056_community_join_requests.sql` menambah kolom `status` pada `community_members`, RLS, dan kolom deskripsi komunitas.

### PART 2 — Logo komunitas
- Upload logo di **Kelola Komunitas** (`community-logo-uploader.tsx`) dengan pratinjau dan tombol **Ganti Logo** / **Hapus Logo**.
- Hanya host `approved` pemilik komunitas yang boleh mengganti logo; kepemilikan diperiksa di server (`setCommunityLogo`/`removeCommunityLogo` di `community-service.ts`, route `src/app/api/communities/[id]/logo/`), bukan hanya di UI.
- Validasi file: `png`/`jpg`/`webp` diverifikasi lewat **magic bytes** (`logo-core.mjs`), batas **2 MB**, lalu diperkecil otomatis agar muat **512×512** dan disimpan sebagai WebP.
- Nama file acak yang aman; file lama dihapus dari storage saat diganti. Bucket `community-logos` beserta policy storage dibuat oleh `supabase/migrations/00057_community_logo.sql` (termasuk kolom `logo_key`, `logo_updated_at`, dan constraint `file_metadata`).
- Logo tampil di daftar & detail komunitas, kartu/detail pertandingan, dan leaderboard komunitas. Satu komponen reusable `src/components/community/community-logo.tsx` dengan prop ukuran, `alt`, dan `loading="lazy"`, serta fallback default bila logo kosong.
- URL logo memakai cache-busting dari `logo_updated_at` (`resolveCommunityLogoUrl` di `src/lib/community/logo.ts`), sehingga logo baru langsung terlihat tanpa menunggu cache.

### Verifikasi
- `npm run test:unit` **279/279** lulus (termasuk `scripts/unit/community-join-flow.test.mjs` dan `scripts/unit/community-logo.test.mjs`).
- `npx tsc --noEmit` bersih, `npm run lint` bersih, dan `npm run build` sukses (exit code 0; hanya peringatan deprecation Node 20 dari `@supabase/supabase-js`).
- **Belum diterapkan ke Supabase live:** migrasi `00056_community_join_requests.sql` dan `00057_community_logo.sql`. REST live masih melaporkan `community_members.status does not exist`, `communities.logo_key does not exist`, dan bucket `community-logos` tidak ada, sehingga fitur Phase 3 akan gagal di database live sampai kedua migrasi dijalankan di Supabase SQL Editor (idempoten).

## Phase 3 - Widget Chat Mengambang & Pencarian Pemain/Host (2026-11-30)

### Widget di semua halaman
- `src/components/chat/floating-chat-widget.tsx` dipasang lewat root `src/app/layout.tsx` menggunakan `floating-chat-loader.tsx` (`dynamic` + `ssr: false`) agar bundel awal tidak bertambah dan widget baru dimuat setelah hidrasi.
- Tombol launcher mengambang di atas tombol WhatsApp; panel berisi daftar percakapan, pencarian, dan thread pesan. Tinggi panel dibatasi `calc(100vh - 16rem)` supaya tidak menabrak navbar sticky pada layar pendek.
- Navbar dan tombol chat di detail pertandingan sekarang membuka widget lewat event `matchpoin:open-chat` (`floating-chat-events.ts`). Halaman penuh `/chat` dan `/chat/[conversationId]` tetap ada sebagai fallback dan bisa dibuka lewat ikon maximize.

### Cari pemain atau host
- Endpoint baru `GET /api/chat/search?q=&role=all|host&limit=` hanya untuk sesi aktif. Pencarian memakai direktori publik (`queryPublicPlayerPage`), jadi profil privat dan akun admin tetap tidak muncul.
- Badge **Host** diambil dari `user_roles` lewat service role (RLS hanya membuka role milik sendiri). Minimal 2 huruf, maksimal 30 hasil.
- Memilih hasil langsung membuat/membuka DM lewat `POST /api/chat` dengan `{ userId }`, lalu thread tampil di widget tanpa berpindah halaman.
- Judul DM kini memakai nama dari view `public_players` sebagai fallback karena RLS menyembunyikan baris `users`/`player_profiles` milik pemain lain; sebelumnya header hanya menampilkan "Pemain (rating)".

### Status belum dibaca
- `chat-service.ts` menghitung `hasUnread` dari `conversation_members.last_read_at` vs `last_message_at` dan menyediakan `markConversationRead()` lewat RPC `mark_conversation_read` (fallback update membership bila migrasi lama belum ada).
- `GET /api/chat/[conversationId]/messages` hanya menulis read receipt saat memang ada pesan belum dibaca, sehingga polling 5 detik tidak menulis terus-menerus. Daftar percakapan di-poll setiap 45 detik hanya saat tab terlihat.
- Tamu tidak melihat launcher sama sekali; widget mengikuti `supabase.auth.onAuthStateChange`.

### Verifikasi
- `npm run test:unit` **373/373** lulus (termasuk `scripts/unit/floating-chat.test.mjs`, 11 tes).
- `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` sukses (exit code 0).
- Playwright: `tests/e2e/floating-chat.spec.ts` (3 tes) dan `tests/e2e/match-chat.spec.ts` (2 tes) lulus. Helper e2e diperbarui untuk redirect login ke `/player`, label tombol "Buat Pertandingan Terbuka", dan rentang MPR open match 1000-16500 agar akun uji bisa bergabung.
- Migrasi database tidak diperlukan untuk fitur ini; RPC `mark_conversation_read` dan kolom `last_read_at` sudah ada di Supabase live.

## Phase 4 - Penyatuan Alur Buat Pertandingan (/matches/new & /host/matches/new) (2026-12-01)

### Alur wizard bersama
- `src/components/matches/match-wizard.tsx` (`MatchWizard`) menyatukan pembuatan pertandingan untuk semua role (`player`, `host`, dan `admin`) dalam wizard 9 langkah: `Komunitas` -> `Jenis` -> `Mode` -> `Jadwal & Lapangan` -> `Privasi` -> `Rentang MPR` -> `Gender` -> `Pengulangan` -> `Peran Host`. Form slot & pemain tidak lagi menjadi langkah tersendiri; jumlah slot diketik manual di langkah `Mode`.
- `src/app/host/matches/new/HostMatchWizard.tsx` kini me-re-export `MatchWizard`, sementara `src/app/host/matches/new/page.tsx` tetap menampilkan kartu format `Mexicano` dan `Catat Hasil`.
- `src/app/matches/new/page.tsx` memakai `MatchWizard` dengan dukungan `?invite=<userId>` (otomatis mode `Tantang` dan lawan terisi), `?category=<MatchCategory>`, dan panel khusus admin (`Susunan tim (Admin)` + `Skor akhir (opsional)` yang dikirim ke `/api/admin/matches/[id]/result`).

### Pembatasan komunitas & rute API
- `src/app/matches/new/page.tsx` memuat komunitas server-side via `listHostCommunities(user.id)` hanya saat pengguna memiliki role `host`. Pemain biasa menerima daftar kosong dan dropdown komunitas dikunci pada "Tanpa komunitas (boleh dilewati)".
- `resolveMatchCommunityId()` di `src/lib/services/match-service.ts` hanya menerima komunitas yang dikelola user sebagai `admin_id` atau `community_hosts` (menolak anggota biasa dengan pesan `"Hanya host komunitas yang dapat memasang komunitas pada pertandingan."`).
- `src/app/api/host/matches/create/route.ts` dibuka untuk semua pengguna masuk (`getSupabaseSession()`), mendukung mode `Open Match` (termasuk `Carikan Lawan`), mode `Tantang` (`inviteOpponent`), serta susunan tim eksplisit admin (`team1UserIds`/`team2UserIds`). Rute `/api/matches/create` tetap dipertahankan untuk kompatibilitas.

### Verifikasi
- `npm run test:unit` **410/410** lulus saat Phase 4 ditutup (`scripts/unit/phase2-host-match.test.mjs` mengikuti wizard saat itu; lihat Phase 5J untuk urutan 9 langkah terbaru).
- `npx tsc --noEmit` bersih (exit code 0).
- `npm run lint` bersih (tanpa warning atau error).
- `npm run build` sukses (exit code 0).

## Phase 5 - Perbaikan Hasil Pertandingan, +1 Match, dan Foto Bersama (2026-12-02)

### Nama pemain tidak lengkap di halaman hasil
- Akar masalah: `isSinglesMatch` di `src/components/matches/match-detail-client.tsx` memakai kolom `match_kind`, padahal kolom itu punya default `'single'` di database dan **tidak pernah diisi** oleh jalur Mexicano (`host-record-service.ts`) maupun data lama (yang hanya punya `metadata.category`). Akibatnya match ganda terbaca sebagai tunggal dan `finalTeam2.slice(0, 1)` membuang pemain keempat.
- Perbaikan: jenis pertandingan kini ditentukan dari `match.category.includes("singles")`, sehingga keempat nama tampil di match `8d9d725a…` dan `198a9a04…` (keduanya `metadata.category = 'mens_doubles'` dengan `match_kind = 'single'`).

### Jumlah match tidak lagi dibekukan (+1 Match)
- `appendRounds()` di `src/lib/matches/mexicano-core.mjs` menyambung ronde baru di belakang jadwal yang ada: ronde lama dikembalikan **identik byte demi byte** (`JSON.stringify` prefix sama) sehingga match yang sudah tersimpan tetap beku, indeks ronde melanjutkan `max(index) + 1`, dan `previousRounds` dipakai generator agar rotasi tetap adil (pemain yang paling sedikit bermain dipilih lebih dulu).
- Tombol **+1 Match** dipasang di dua tempat: panel rotasi `/matches/[id]` (`match-rotation-panel.tsx`) dan scheduler Mexicano `/host/matches/mexicano` (`mexicano-scheduler.tsx`). Keduanya tidak lagi terhalang `scheduleLocked`; yang dikunci hanya mode/urutan, bukan jumlah match.
- `changeMatchCount()` di scheduler tetap diblokir saat jadwal terkunci karena menurunkan jumlah akan menghapus ronde tersimpan.

### Nama pemain tidak boleh terisi 2x dalam satu match
- Modul baru `src/lib/matches/lineup-core.mjs` (+ `.d.mts`) berisi `filledSlotIds()`, `selectablePlayers()`, `findDuplicatePlayerId()`, dan `DUPLICATE_PLAYER_MESSAGE`.
- Dropdown `PlayerSelect` (panel rotasi) dan `PlayerSlot` (scheduler Mexicano) memakai `selectablePlayers(players, filledSlotIds(match.teamA, match.teamB), id)` sehingga pemain yang sudah menempati slot lain tidak bisa dipilih lagi, sementara nilai yang sedang aktif tetap tampil.
- Server tetap memvalidasi: `updateMatchLineup()` di `src/lib/services/match-service.ts` melempar `DUPLICATE_PLAYER_MESSAGE`. Generator Mexicano sendiri sudah bebas duplikat (diuji fuzz 2000 operasi untuk roster 4–12 pemain).

### Foto bersama Open Match (opsional, satu foto)
- Modul murni `src/lib/matches/group-photo-core.mjs` (+ `.d.mts`) menyimpan referensi di `matches.metadata.group_photo` (`{ path, uploaded_by, uploaded_at }`) — tidak perlu kolom/tabel baru, dan unggahan baru otomatis menggantikan yang lama sehingga selalu paling banyak satu foto.
- Berkas disimpan di bucket **publik** `match-results` (bukan `match-proofs` yang privat), mengikuti layout RLS bucket: `matches/{matchId}/{userId}/{uuid}.{ext}`. Validasi memakai ulang `validatePhotoProof` (magic bytes, EXIF/GPS dibuang) dengan batas 5 MB.
- Rute baru `POST`/`DELETE /api/matches/[id]/group-photo`; hak akses dijaga `assertMatchPhotoAccess()` (penyelenggara atau peserta terkonfirmasi). Peserta memakai admin client untuk menulis `matches` karena RLS hanya mengizinkan penyelenggara.
- UI `src/components/matches/group-photo-panel.tsx` dirender di `match-detail-client.tsx` sebagai panel di bawah susunan pemain. Foto bersifat opsional: tidak ada satu pun jalur kirim hasil yang mewajibkannya.

### Verifikasi
- `npm run test:unit` **460/460** lulus, termasuk berkas baru `scripts/unit/lineup-core.test.mjs`, `scripts/unit/mexicano-append-rounds.test.mjs`, dan `scripts/unit/group-photo.test.mjs`.
- `npx tsc --noEmit` bersih, `npm run lint` bersih.
- Playwright manual: halaman `8d9d725a…` dan `198a9a04…` menampilkan 4 nama pemain; `+1 Match` menambah Match 9 pada jadwal 8 ronde tersimpan beserta notice "Match 9 ditambahkan. Match yang sudah tersimpan tidak berubah."; dropdown slot kedua tidak lagi memuat pemain yang sudah dipakai slot pertama; unggah → muat ulang → hapus foto bersama berhasil dan objek Storage benar-benar terhapus (0 sisa di bucket).
- Migrasi database tidak diperlukan; bucket `match-results` beserta RLS-nya sudah ada di Supabase live.

## Phase 5K - Hasil Pertandingan Beku & Indikator "Hasil tersimpan" (2026-12-02)

### Nama pemain pada hasil tidak berubah setelah roster diedit
- Akar masalah: kartu aktivitas `/matches` dan kartu hasil di detail laga menyusun nama dari `match_participants` + `public_players` saat ini. Saat host menghapus pemain, nama pada hasil yang sudah dikirim ikut hilang/berubah.
- Perbaikan: saat hasil dikirim, `buildResultTeamSnapshot()` di `src/lib/services/rating-service.ts` membekukan `{ userId, name, rating, isOrganizer }` per tim ke `match_results.metadata.team_snapshot` beserta `snapshot_at`.
- Edit skor sebelum konfirmasi mempertahankan snapshot pertama (`existingMeta.team_snapshot ?? teamSnapshot`), sehingga nama yang sudah tampil tidak berubah hanya karena skor diperbaiki.
- Jalur `host-record-service.ts` (Catat Hasil/Mexicano) juga menulis snapshot yang sama.
- `getRecentMatchActivity()` membaca snapshot lebih dulu; pemain yang sudah dihapus tetap ikut diambil dari snapshot agar nama dan avatar tidak hilang. Detail laga (`match-detail-client.tsx`) memakai `result.teamSnapshot` untuk label tim dan pemenang.

### Form hasil menutup otomatis setelah dikirim
- Setelah `Kirim Hasil` sukses, form skor langsung ditutup, state skor/foto direset, dan halaman menggulir ke kartu hasil.
- Kartu hasil menampilkan badge **Hasil tersimpan** permanen serta notice hijau `role="status"` yang menjelaskan skor dan nama sudah dikunci dan lawan punya 24 jam untuk konfirmasi/sanggahan.

### Verifikasi
- `npm run test:unit` **493/493** lulus, termasuk berkas baru `scripts/unit/result-freeze.test.mjs`.
- `npx tsc --noEmit` bersih, `npm run lint` bersih.
- Tidak ada perubahan skema; snapshot disimpan di kolom JSONB `match_results.metadata` yang sudah ada, sehingga tidak perlu migrasi.

## Phase 5L - Penataan Kartu Aturan & Aksi di Detail Laga (2026-12-02)

- `MatchRulesCard` dipindahkan dari kolom utama ke sidebar, tepat di atas blok **Alur Verifikasi**.
- Tombol **Kirim Hasil** di kartu **Aksi** (sidebar) dihapus; tombol tetap tersedia di kartu **Hasil Pertandingan** di bagian bawah halaman.
- Saran format pada detail laga diseragamkan ke **Race to 6 poin** (`raceTo` memakai `DEFAULT_RACE_TO_SCORE`), termasuk badge ringkas di header.
- Verifikasi: `npm run test:unit` **496/496** lulus (termasuk `scripts/unit/match-detail-layout.test.mjs`), `npx tsc --noEmit` bersih, `npm run lint` bersih.

## Phase 5M - Mexicano Pasangan Tetap & Avatar yang Gagal Dimuat (2026-12-06)

### Pasangan tetap di Mexicano
- Hub `/host/matches/new` mendapat kartu **Mexicano Pasangan Tetap** yang membuka `/host/matches/mexicano?pairs=1`; halaman Mexicano meneruskan `searchParams.pairs === "1"` sebagai `initialFixedPartnerMode`.
- Panel baru di scheduler (`src/components/matches/mexicano-scheduler.tsx`) memungkinkan host mengunci dua pemain. Kunci disimpan bersama sisa sesi di `localStorage` (`matchpoin.mexicano.v2`) dan dipulihkan hanya untuk pemain yang masih ada di daftar.
- `src/lib/matches/mexicano-core.mjs` menambah `normalizePartnerLocks()`: kunci yang menunjuk pemain tak dikenal, menduplikasi pemain, atau bertabrakan dibuang, sehingga entri `localStorage` yang basi tidak pernah merusak jadwal.
- `planLockedRound()` memperlakukan pasangan sebagai satu unit rotasi (selalu bermain atau istirahat bersama) dan tetap menyeimbangkan jumlah main; `buildLockedDoublesMatches()` memasangkan pemain bebas kuat–lemah lalu memilih lawan dengan selisih kekuatan terkecil, memprioritaskan tim yang belum pernah bertemu.
- `generateSchedule()`, `appendRounds()`, dan `regenerateAfterSwap()` menerima `partnerLocks`, sehingga kunci tetap berlaku saat menambah match maupun saat menukar pemain. Mode tunggal mengabaikan kunci.

### Bug yang ditemukan saat menutup pekerjaan ini
- `lineupLocked` sempat memakai `fixedPartnerMode && mode === "doubles"`, sehingga menyalakan mode pasangan tanpa satu pun kunci mematikan seluruh dropdown pemain. Sekarang memakai `locksActive` (mode aktif **dan** ada pasangan terkunci).
- `regenerateAfterSwap()` dipanggil tanpa `partnerLocks` dari scheduler, sehingga menukar satu pemain diam-diam membubarkan pasangan tetap pada ronde-ronde setelahnya.
- Pesan kunci pada kartu match tidak lagi menampilkan "skor sudah tersimpan" untuk kunci pasangan.

### Avatar yang gagal dimuat
- `NavbarAvatar` memakai state `broken` + `onError` agar URL OAuth kedaluwarsa atau berkas Storage yang hilang kembali ke ikon pengguna, bukan lingkaran kosong.
- `signAvatarUrl()`/`signAvatarUrls()` melewati URL `http(s)` lewat `normalizeAvatarUrl()` sehingga garis miring ganda dari env tetap dirapikan.
- `compressImage()` menolak gambar di bawah 8×8 piksel supaya berkas rusak tidak tersimpan sebagai avatar satu piksel.
- `PlayerCard` memakai `min-w-0`/`shrink-0` agar nama panjang tidak mendorong badge rating keluar kartu.

### Verifikasi
- `npm run test:unit` **547/547** lulus, termasuk berkas baru `scripts/unit/mexicano-partner-lock.test.mjs` (9 test) dan tambahan di `scripts/unit/avatar-url.test.mjs`.
- `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` berhasil.
- Tidak ada perubahan skema database.

## Phase 5N - Edit Pengaturan Pertandingan Setelah Dibuat (2026-12-10)

### Host dapat "membuat ulang" pengaturan tanpa membuat match baru
- Modul murni `src/lib/matches/match-settings-core.mjs` (+ `.d.mts`) memuat aturan edit yang sama dengan wizard pembuatan: status yang boleh diedit (`open`/`full`), batas judul 3–100 karakter, jadwal WITA (+08:00) dengan durasi 30 menit–12 jam dan larangan jadwal lampau, normalisasi rentang MPR 0–4.999, normalisasi pengulangan, serta `resolveSettingsCapacity()` yang tidak pernah menurunkan kapasitas di bawah jumlah peserta aktif.
- `updateMatchSettings()` di `src/lib/services/match-service.ts` hanya untuk penyelenggara (`assertOrganizer`), menolak ajakan sparring (`is_challenge`), dan menghitung ulang `matches.max_players` + `metadata.open_slots` dari baris peserta aktif. Jenis pertandingan (tunggal/ganda) kini juga dapat diubah; `match_kind`, kategori, dan kapasitas dihitung ulang, dengan batas aman saat menurunkan ke tunggal pada format standar (maksimal 2 peserta aktif).
- `resolveSettingsCapacity()` menjaga kapasitas tepat sesuai format (tunggal 2, ganda 4, host tidak dihitung dua kali) dan `updateMatchSettings()` ikut menyinkronkan kolom `status` (`full`/`open`) seperti `updateMatchCapacity`, sehingga slot yang dibuka kembali pada pertandingan `full` benar-benar bisa diisi.
- Rute baru `PATCH /api/matches/[id]/settings` dengan rate limit `match-settings:<userId>` (20 permintaan / 10 menit), `logError`, dan pesan error Indonesia lewat `safeApiErrorMessage`.
- Privasi kini disinkronkan: `is_private` ditulis bersama `metadata.match_type` (`private`/`open`) agar pemeriksaan "Open Match" pada tambah pemain komunitas, susunan tim, dan kapasitas tidak bertentangan setelah host mengubah privasi.

### Data privasi dan formulir edit di halaman pertandingan
- `MATCH_SELECT`, `MatchRow`, dan `buildMatchDetail()` kini memuat `is_private`; `OpenMatchDetail.isPrivate` diisi dari kolom tersebut (fallback `metadata.match_type === "private"`), sehingga panel komunitas dan flag privat memakai data yang benar (sebelumnya selalu `undefined`).
- Komponen baru `src/components/matches/match-settings-panel.tsx` (Card + `PATCH` + `router.refresh()`) dirender di `match-detail-client.tsx` hanya untuk `viewer.isOrganizer`, bukan ajakan sparring, dan selama status `open`/`full`. Form mencakup judul, deskripsi, format tunggal/ganda, tanggal + satu kolom **Jadwal Match** (rentang jam `HH:mm - HH:mm`), provinsi/kota, lapangan, rentang MPR, gender, privasi, dan slot terbuka.
- Deskripsi mempertahankan baris baru: panel mengirim teks apa adanya dan detail merendernya dengan `whitespace-pre-line`, sehingga Enter yang diketik host tidak lagi menyatu saat ditampilkan.
- Halaman `src/app/matches/[id]/page.tsx` memuat provinsi/kota aktif lewat `getActiveCities()` hanya untuk penyelenggara lalu meneruskannya ke panel.

### Verifikasi
- `npm run test:unit` **624/624** lulus, termasuk berkas baru `scripts/unit/match-settings-edit.test.mjs` (15 test: aturan murni, kapasitas default, sinkronisasi status, deskripsi multi-baris, ubah format, dan jadwal gabungan).
- `npx tsc --noEmit` bersih, `npm run lint` bersih, `npm run build` berhasil (rute `/api/matches/[id]/settings` ikut ter-build).
- Tidak ada perubahan skema database; RLS `organizers can update their matches` sudah ada dan kolom `matches.gender`/`is_private` sudah tersedia.

## Phase 5O - Satukan pengelolaan pertandingan host & rapikan "Pertandingan Saya" (2026-12-12)

### Satu pintu membuat pertandingan
- `/matches/new` menjadi satu-satunya halaman **Buat Pertandingan**, untuk host maupun pemain. Semua tautan (beranda pemain, papan peringkat, daftar pemain, catat hasil) diarahkan ke sana.
- Alamat lama tetap hidup sebagai pengalihan agar bookmark tidak 404: `/host/matches` → `/host`, `/host/matches/new` → `/matches/new`, dan `/host/matches/mexicano` → `/matches/new`.
- `MexicanoScheduler` mandiri (`src/components/matches/mexicano-scheduler.tsx`) dan re-export `HostMatchWizard` dihapus. Format Mexicano kini dipilih langsung di wizard pembuatan, dan rotasi per-match diatur di detail laga.

### Dasbor host dan halaman komunitas
- `/host` kini berisi daftar **Pertandingan yang Anda Buat** (termasuk laga yang host tidak ikuti), tombol **Buat Pertandingan**, **Catat Hasil**, dan ringkasan komunitas (Host Utama, anggota, WhatsApp, tautan referral, QR, daftar pendaftar). Kartu Mexicano dihapus.
- Pengelolaan komunitas (logo, pengaturan, daftar host, pengajuan host, permintaan bergabung, anggota & undangan) dipindahkan ke `/communities/[id]` dan hanya dirender untuk host komunitas tersebut; pemain biasa tidak melihatnya.
- Penghapusan permanen di daftar match host dihapus. Pembatalan tetap lewat kartu **Aksi** di detail laga; hapus data khusus tetap milik Super Admin.

### "Pertandingan Saya" lebih lengkap
- `getMyMatches` kini menyertakan permohonan slot `pending`/`rejected` dan pertandingan yang dibuat pengguna sebagai host (termasuk laga tanpa baris peserta). `OpenMatchDetail.viewerParticipationStatus` menandai status keikutsertaan.
- `/matches/mine` menampilkan bagian **Permohonan Slot Menunggu** dan **Permohonan Slot Ditolak**. Kartu laga yang dibuat pengguna tetap memakai bagian normal dengan lencana **Anda buat**.

### Nama host dan kartu Aksi
- Kartu **Jadwal Pertandingan Terdekat** di beranda dan daftar **Pertandingan Mendatang** di dasbor pemain kini menampilkan nama host.
- Isi kartu **Aksi** di detail laga disatukan dalam satu variabel `actionCardContent` yang dipakai versi mobile (bawah) dan desktop (sidebar). Tombol **Batalkan Pertandingan** kini juga tersedia di mobile untuk host/peserta.

### Hapus per match di panel rotasi/Mexicano
- Setiap kartu match di panel rotasi mendapat tombol **Hapus**. Match draft dibuang dari susunan lokal; match tersimpan dikirim ke `DELETE /api/host/matches/[id]`.
- Migrasi **00095** memperbarui RPC `admin_delete_match`: host boleh menghapus match yang hasilnya masih `pending`, tetapi hasil `confirmed`, `under_review`, atau `disputed` ditolak dengan pesan jelas. Tombol tetap terlihat agar host tahu alasannya; Super Admin tetap tanpa batas. Migrasi sudah diterapkan di database live dan tercatat di `schema_migrations` (`npm run audit:migrations` → bersih).

### Verifikasi
- `npx tsc --noEmit` bersih. `npm run test:unit` diperbarui untuk menghapus acuan ke scheduler/hub lama dan menambah pengujian alur baru; sisa kegagalan hanya tes lama yang tidak terkait (admin settings, liga, footer) dan sudah gagal sebelum perubahan ini.
