# MATCHPOIN — Production Audit, Data Cleanup & Launch Readiness

**Date:** 2026-12-08
**Target:** https://matchpoin.web.id (Makassar tennis matchmaking)
**Production backend:** Supabase project `flbiltsyobllkxydyufq`
**Method:** read-only PostgREST + Supabase Management API SQL + Playwright browser audit + local quality gates.
**Writes performed:** audit awal read-only; mulai Fase B ke bawah ada tulisan terbatas ke produksi (migrasi, hard-delete dengan persetujuan owner, rekonsiliasi) — semua dicatat per fase di §12. Restore point tersedia di `backups/`.

---

## 0. Verdict

> ## 🟡 CONDITIONAL GO
>
> **Score: 68 / 100**
>
> The product is functionally complete, structurally sound, and the mobile experience is genuinely good.
> But production is running **one major migration behind the codebase**, which makes the rating system
> internally inconsistent and leaves four RPCs callable by anonymous visitors. Those two items — plus the
> visible test data — must be resolved before a public launch.
>
> **Conditional on:** (1) applying the pending MPR v4 migration, (2) locking down the anonymous RPCs,
> (3) a scoped test-data cleanup with a fresh backup, (4) fixing the `full`-match listing bug.
> Everything else is P2/P3 and can ship after launch.

---

## 1. Critical Findings

### 🔴 C-1 — Migration `00069_mpr_elo.sql` is NOT applied to production

This is the single most important finding, and it explains a surprising number of the other issues.

Verified live via the Management API:

| Object | Migration 00069 intends | Production actually has |
|---|---|---|
| `chk_player_ratings_current_v4` (`BETWEEN 0 AND 4999`) | created | **absent** |
| `chk_player_ratings_current_v3` (`BETWEEN 1000 AND 16500`) | dropped | **still present** |
| `player_ratings.current_rating` default | `1000` | `3000` |
| `player_ratings.rating_algorithm_version` | `4` | `2` |
| `public.mpr_v3_to_v4()` | created | **absent** |
| `mpr_set_player_rating()` body | `GREATEST(0, LEAST(4999, …))` | `GREATEST(1000, LEAST(16500, …))` |
| `apply_match_rating_change()` body | `0…4999`, `SET search_path TO 'public','pg_temp'` | `1000…16500`, `SET search_path TO 'public'` |
| `anon` EXECUTE on the three rating RPCs | revoked | **still granted** |

Everything from migrations `0001`–`00068` **is** applied (communities, disputes, feedback, walkover
reports, cancellation requests, tournaments, leagues, match chat, `register_for_competition`,
`assign_signup_role`, `has_role` all exist). The drift starts precisely at 00069.

There is **no migration-tracking table** in the database, so nothing tells you which migrations are in.
That is itself a finding (see F-1).

**Consequences:** the rating scale in the database is still v3 (1000–16500) while the application code
(`src/lib/rating/mpr-core.mjs`, `src/lib/matches/host-match-core.mjs`) is v4 (0–4999). Ratings written
today are clamped to the wrong range and cannot be reinterpreted cleanly later.

---

### 🔴 C-2 — Any visitor can rewrite any player's rating

`mpr_set_player_rating`, `apply_match_rating_change`, `apply_match_rating_changes` and
`award_match_exp` are all `SECURITY DEFINER` (so they bypass RLS) and all still have `EXECUTE` granted
to **both `anon` and `authenticated`**. None of them perform any internal authorization check — no
`auth.uid()`, no participant check, no admin check.

Verified live:

```
                              anon EXECUTE   authenticated EXECUTE
mpr_set_player_rating         ✅ true        ✅ true
apply_match_rating_change     ✅ true        ✅ true
apply_match_rating_changes    ✅ true        ✅ true
award_match_exp               ✅ true        ✅ true
```

`mpr_set_player_rating(p_user_id uuid, p_rating integer, …)` takes the user id as an argument and
performs no identity check at all. Anyone with the anon key (public by design) can call:

```
POST /rest/v1/rpc/mpr_set_player_rating
{ "p_user_id": "<victim-uuid>", "p_rating": 16500 }
```

…and set that player's rating to the maximum. `apply_match_rating_change` additionally writes a
`rating_history` row, so the forgery is *backed by a plausible audit trail*. The `player_ratings` RLS
policies themselves are correct — the hole is entirely in the RPC grant layer.

**The blast radius is the whole product:** leaderboard, matchmaking, and `public_players` (which reads
`r.current_rating`) all reflect a forged rating immediately.

Migration 00069 §992–999 already contains the fix (`REVOKE … FROM PUBLIC; GRANT … TO authenticated,
service_role`). Applying it closes this. The app already applies ratings server-side, so the client can
switch to `createAdminClient()` (service role) — see `rating-service.ts:1365`.

**Note for contrast:** the functions that *are* correctly guarded prove the pattern works —
`confirm_match_result` checks `auth.uid()` + participant + not-self, `admin_resolve_match` requires
`has_role(v_uid,'admin')`, `resolve_match_dispute` requires host-or-admin, and `join_match` is not
granted to `anon` at all.

---

### 🔴 C-7 — A player can self-join any match as *confirmed*, bypassing host approval

`match_participants` RLS, verified live:

| Policy | `USING` / `WITH CHECK` |
|---|---|
| `users can join as themselves` | `WITH CHECK (user_id = auth.uid())` **only** |
| `participants and organizers can update` | self **or** organizer — **no column restrictions** |

The INSERT policy checks nothing but identity. The inserter controls every other column, including
`is_organizer` and `metadata->>'status'`. So with their own JWT, any logged-in user can:

```
POST /rest/v1/match_participants
{ "match_id": "<full or private match>", "user_id": "<self>",
  "is_organizer": false, "team": 1, "metadata": { "status": "confirmed" } }
```

→ they appear as a **confirmed** player without ever going through `acceptParticipantRequest`
(`match-service.ts:1316`). They can then submit and confirm results and earn rating + EXP, because
`award_match_exp` and the MPR engine both treat `is_organizer OR metadata.status='confirmed'` as
eligible. Setting `is_organizer: true` on their own row additionally places them on the host team.

**Second exploit — re-entry after removal.** `removeMatchParticipant` demotes a player by setting
`metadata.status` to `cancelled`/`rejected` and clearing the row via `left_at`. Because the UPDATE
policy has no column scope, the removed player can simply `PATCH` themselves back:

```
PATCH /rest/v1/match_participants?user_id=eq.<self>
{ "metadata": { "status": "confirmed" }, "left_at": null }
```

The app enforces organizer-only mutations correctly (`assertOrganizer` at 9 call sites), but **RLS does
not enforce it independently** — so any direct REST call bypasses the application layer entirely.

**Fix:** scope the INSERT policy to
`WITH CHECK (user_id = auth.uid() AND is_organizer = false AND COALESCE(metadata->>'status','pending') = 'pending')`,
and move roster mutations (accept / reject / remove) behind `SECURITY DEFINER` RPCs that verify the
caller is the organizer.

---

### 🟠 C-8 — Players can self-grant the verified badge

`player_profiles` RLS, verified live: `users can update their own profile` — `USING (user_id = auth.uid())`
with **no column restriction**. The table has `is_verified_player BOOLEAN NOT NULL DEFAULT false`, which
is a trust signal surfaced in `public_players`.

```
PATCH /rest/v1/player_profiles?user_id=eq.<self>
{ "is_verified_player": true }
```

Only `users.role` is protected (trigger `guard_role_column` + column `REVOKE UPDATE`, migration 00017).
There is no equivalent guard for `player_profiles` columns.

**Fix:** add a BEFORE UPDATE trigger, or `REVOKE UPDATE (is_verified_player)` + an admin RPC.

---

### 🔴 C-3 — `full` matches appear in the default available-match listing

`getOpenMatches()` in `src/lib/services/match-service.ts` (line ~2728) includes status `full` in its
default predicate. Per the product rule, full matches must not appear by default but must remain
visible in history, host management, player activity, and an opt-in filter.

There is **no "show full" filter** in the UI to compensate, so today a full match is simply
indistinguishable from an open one in the listing.

---

### 🟠 C-4 — `join_match` hard-blocks players outside the recommended MPR range

The product rule is explicit: the host-selected MPR range is a **recommendation, not an eligibility
gate** — a player outside it must still be able to submit a participation *request*.

Live `join_match` does this:

```sql
v_max_rating := COALESCE(NULLIF(v_match.metadata ->> 'max_rating', '')::INTEGER, 9999);
...
IF v_rating < v_min_rating OR v_rating > v_max_rating THEN
  RETURN jsonb_build_object('success', false, 'reason', 'rating_range', …);
```

Two defects in one block:
1. It **rejects** instead of downgrading to a request.
2. The fallback `max_rating` default is `9999`, which exceeds the 4999 official scale — a match with no
   `max_rating` set silently accepts anyone up to 9999, i.e. nobody on the v4 scale is ever excluded by
   the upper bound, while the lower bound (`0`) is also unenforced. The gate is therefore both too
   strict and too loose at the same time.

---

### 🟠 C-5 — Capacity can be oversubscribed under concurrency

`acceptParticipantRequest()` (`match-service.ts` lines 1316–1439) reads the current participant count,
decides there is room, and inserts — with no row lock and no transaction. Two hosts accepting two
requests simultaneously can both pass the check and oversubscribe the match.

The DB has a partial backstop (`valid_player_count: current_players <= max_players`), but
`update_match_player_count()` is an `AFTER … INSERT OR DELETE OR UPDATE` trigger, so by the time
`current_players` is recomputed the offending row is already committed. The trigger also only counts
rows where `is_organizer OR metadata->>'status' = 'confirmed'`, so *pending* requests bypass the count
entirely.

---

### 🟠 C-6 — `MAX_OPEN_MATCH_CAPACITY` (200) exceeds the DB check (16)

`matches_max_players_check` live is `max_players >= 2 AND max_players <= 16`.
The application constant allows up to **200**. Any capacity update above 16 will fail at the database
with a constraint violation rather than being clamped or rejected with a friendly message.

The README's "+2 headroom" model is gone; `maxParticipantRows()` is dead code.

---

## 2. Data Cleanup Report

### 2.1 Account classification (65 users)

| Bucket | Count | Evidence |
|---|---|---|
| **Seeded — `is_dummy = true`** | 25 | `dummy-*@matchpoin.test`, bio "Pemain uji MATCHPOIN", created by `scripts/supabase/seed-dummy.mjs` in 4-second batches |
| **Seeded — test email pattern, flag OFF** | 22 | `demo.player.N.*@matchpoin.id` (2026-11-14), `player1..10@gmail.com` (2026-11-28, 4 accounts per second), `test.dummy.auth@matchpoin.id` |
| **Real candidates** | 18 | see below |

**The 18 real candidates** — with activity and provenance:

| Name | Email | Created | Org | Part | Confirmed results | Role |
|---|---|---|---|---|---|---|
| aabdiar | aabdiar@gmail.com | 2026-11-11 | 7 | 37 | 14 | player |
| Syauqi | andiabdiarwahab@gmail.com | 2026-11-13 | 3 | 3 | 2 | player |
| matchpoin.id | matchpoin.id@gmail.com | 2026-11-13 | 4 | 7 | 2 | **admin** |
| digiteks | digitalteknosolution@gmail.com | 2026-11-20 | 2 | 11 | 2 | player |
| Rizky Tennis | rizky.tennis@makassar.id | 2026-11-11 | 0 | 2 | 1 | player |
| Nurul Hidayah | nurul.tennis@makassar.id | 2026-11-11 | 0 | 0 | 0 | player |
| Fauzan Rahman | fauzan.tennis@makassar.id | 2026-11-11 | 0 | 0 | 0 | player |
| Dian Sastrowardoyo | dian.tennis@makassar.id | 2026-11-11 | 0 | 0 | 0 | player |
| *(+ 10 more, mixed activity)* | | | | | | |

**⚠️ Ambiguous — do NOT auto-delete.** The four `@makassar.id` accounts are *probably* seeded:
they were all created within the same second on 2026-11-11, three have zero activity, and the name
"Rizky Tennis" appears in `scripts/unit/whatsapp.test.mjs` and `player-name.test.mjs` as fixture data.
**But** `aabdiar` was created in the same batch and is unambiguously real, and Rizky has 2 real
participations with a confirmed result. Domain alone is not proof. **Recommendation: keep, or ask the
owner directly.** No automatic action.

**✅ Confirmed keep.** The five `admin.komunitas1-5@gmail.com` accounts are genuine community hosts
with heavy real activity (Admin IKA17 organized 37 matches). Do not touch.

### 2.2 Match / result data

| Metric | Value |
|---|---|
| Total matches | 241 |
| Test-derived | 168 (70%) |
| Real-user data | 73 (30%) |
| Participants | 611 |
| Results | 192 |
| Rating history rows | 405 |
| EXP awards | 421 |
| Communities / tournaments / leagues | 6 / 5 / — |

**Status distribution:**

```
confirmed   109
completed    82
open         31
full         13
expired       3
cancelled     2
pending       1
```

The `match_status` enum in production is
`{open, full, in_progress, completed, cancelled, disputed, pending, confirmed, rejected, expired, declined}` —
11 values. Several (`rejected`, `declined`, `in_progress`, `disputed`) have **zero rows**, so they are
dead states in practice but must not be removed from the enum without a migration.

### 2.3 Test data currently visible to the public

This is the most visible launch blocker — a visitor sees it in the first ten seconds:

- **Homepage:** matches titled `[Uji]`, `sdfghjkl`, `FICC`, `sdfsdf`.
- **Leaderboard:** populated *entirely* by dummy players.
- **`/players`:** shows "Player 1", "Andi Pratama" (dummy) alongside real names.
- **Tournament standings:** list dummy participants.

### 2.4 Backup / recovery readiness — 🔴 NOT READY

| Check | Status |
|---|---|
| `pg_dump` on PATH | ❌ not installed |
| `SUPABASE_DB_URL` in `.env.local` | ❌ not set → `npm run db:backup:supabase` cannot run |
| `SUPABASE_ACCESS_TOKEN` present | ✅ yes |
| Latest full backup | 2026-11-30 — **8 days stale** |
| Available backups | `phase1-2026-11-30…` (communities, community_members, host_applications), `phase2-…`, `community-invite-…` |

The existing backups are **table-scoped JSON snapshots via the Management API**, not full database dumps.
`backups/phase2` covers `matches`, `match_participants`, `match_invitations`, `match_results`,
`communities`, `community_hosts`, `community_members`, `user_roles`, `player_ratings` — which is
conveniently most of what a cleanup would touch, but it is 8 days old and does not include
`users`, `player_profiles`, `rating_history` or `match_exp_awards`.

**Before any cleanup:** run `scripts/supabase/backup-phase2.mjs` (Management API, works today, no
`pg_dump` needed) extended to also snapshot `users`, `player_profiles`, `rating_history`,
`match_exp_awards`, and verify the written JSON round-trips.

### 2.5 Proposed cleanup tiers — **awaiting approval**

No tier has been executed. Nothing below has been run against production.

| Tier | Scope | Rows affected (est.) | Risk | Reversible? |
|---|---|---|---|---|
| **T0 — Read-only snapshot** | Extended JSON backup of all affected tables | — | none | n/a |
| **T1 — Hide, don't delete** | Set `is_dummy = true` on the 22 pattern-matched test accounts; exclude `is_dummy` from public queries | 22 users + their public visibility | **Low** | ✅ trivially |
| **T2 — Suppress test matches** | Soft-archive the 168 test-derived matches from the *public* listing only (keep in host management + history) | ~168 matches | **Low–Medium** | ✅ flag-based |
| **T3 — Delete dummy accounts** | Hard-delete the 25 `is_dummy=true` accounts and cascade their matches/results | 25 users, ~168 matches, ~611 participant rows, ~192 results | **High** | ⚠️ only from backup |
| **T4 — Delete pattern-matched accounts** | The 22 `demo.player.*` / `playerN@gmail.com` accounts | 22 users + their ~10 participant rows | **Medium** | ⚠️ from backup |

**Recommended: T0 → T1 → T2, then stop and review.** T3/T4 only after a verified backup and an
explicit owner sign-off. Note that `is_dummy` is already the designed mechanism for this
(`supabase/migrations/00039_dummy_marker.sql` explicitly documents dummy players as intentionally
public), so T1/T2 work *with* the existing architecture rather than against it.

**Never delete:** the 5 `admin.komunitas*` hosts, `aabdiar`, `matchpoin.id` (admin), any confirmed
result, any match with real-user participants.

---

## 3. Functional Test Results

### 3.1 Automated gates (run locally)

| Gate | Command | Result at audit | Result after Phase A |
|---|---|---|---|
| Type check | `npm run typecheck` | ✅ clean | ✅ **exit 0** |
| Unit tests | `npm run test:unit` | 🟡 531 / 537 (6 failures) | ✅ **563 / 563, exit 0** |
| RLS audit | `npm run audit:rls` | 🟡 exit 1 (2 FAIL, 65 INFO) | ✅ **exit 0 (0 FAIL, 0 WARN, 65 INFO)** |

**All 6 original failures were stale assertions, not product bugs** — resolved in Phase A:

| Test | Root cause | Fix |
|---|---|---|
| `league-main-event` | read deleted `src/components/tournaments/league-qualification-leaderboard.tsx` | repointed to `qualification-core.mjs` + `competition-service.ts`; added 3 new tests for MPR ranking, doubles averaging, and confirmed-only results |
| `ranked-matches` | same deleted file in the read list | removed the entry |
| `tournament-categories` | same deleted file | repointed to `qualification-core.mjs` |
| `match-activity` | asserted copy `Terbuka untuk dilihat semua pemain`, removed in a UI refactor | assert the current empty-state copy instead |
| `phase6-workflow` | asserted `overflow-x-auto` + `sm:min-w-[640px]`; the responsive strategy changed to progressive column hiding | assert the column-hiding strategy (which is what actually keeps 375px overflow at 0) |
| `rating-tier` | asserted `RATING_TIER_OPTIONS.map` on the leaderboard; it now derives `LEVEL_FILTERS` from `RATING_TIERS`, and also read the deleted component | assert the current derivation + repoint the qualification assertions |

The test count rose from 537 to 563 because the repointed files gained coverage of invariants that
were previously only implied by the deleted component.

> **Why this mattered:** a suite with 6 permanent red tests trains everyone to ignore the suite.
> The failures were cheap to fix and the fix *increased* coverage rather than deleting assertions.

### 3.2 Live-page verification (Playwright, real browser)

| Route | Result |
|---|---|
| `/` | ✅ renders — ⚠️ shows test data (`[Uji]`, `sdfghjkl`, `FICC`, `sdfsdf`) |
| `/matches` | ✅ renders — ⚠️ includes `full` matches (C-3) |
| `/players` | ✅ **49 players** — the earlier "empty state" was a false alarm from a plain HTTP fetch; the page is client-rendered |
| `/leaderboard` | ✅ renders — ⚠️ entirely dummy players |
| `/tournaments` | ✅ renders |
| `/tournaments/daftar` | 🟡 renders — 1 resource 404 |
| `/communities` | ✅ renders |
| `/login`, `/register` | ✅ render |
| `/matches/mine` (anonymous) | ✅ **redirects to `/login?redirectTo=/matches/mine`** — correct, not a leak |
| `/host/matches` | ❌ **404** |

### 3.3 Not testable in this audit

These require credentials or production infrastructure that this audit deliberately did not touch:

- **End-to-end flow:** register → create match → join → host approve → submit result → confirm → MPR/EXP update.
  No test credentials exist, and **creating accounts in the production DB was explicitly out of scope.**
  This is the largest single gap in the audit. A staging project, or two throwaway accounts created with
  owner approval, would close it.
- Email delivery (SMTP / Resend) — `SMTP_PASSWORD` is set but no send was attempted.
- Real WhatsApp sends (GOWA) — credentials present, not exercised.
- Vercel cron scheduling — `CRON_SECRET` present, schedule not verified.
- Production TTFB / INP from a real device.
- Physical iOS Safari.

---

## 4. MPR Scale Consistency

**Official scale:** 0–4,999, five divisions. Single source of truth: `src/lib/rating/mpr-core.mjs`.
Server-side range validation: `src/lib/matches/host-match-core.mjs` (hardcoded 0 / 4999). ✅ **Code is consistent.**

**Production is not.**

| Layer | Scale | Status |
|---|---|---|
| `mpr-core.mjs` (client) | 0–4,999 | ✅ |
| `host-match-core.mjs` (server validation) | 0–4,999 | ✅ |
| `player_ratings` CHECK constraints | **1,000–16,500** (v3) | ❌ |
| `player_ratings.current_rating` default | **3,000** | ❌ (should be 1,000) |
| `rating_algorithm_version` | **2** | ❌ (should be 4) |
| `mpr_set_player_rating()` clamp | **1,000–16,500** | ❌ |
| `apply_match_rating_change()` clamp | **1,000–16,500** | ❌ |
| `join_match` `max_rating` fallback | **9,999** | ❌ (off-scale) |
| `rating_history` CHECK constraints | **1,000–16,500** | ❌ |

**User-visible symptom:** ratings render unformatted — `3500` instead of `3.500` — in roughly **13 places**.
This is a downstream effect of the v3/v4 split, not an independent formatting bug.

**Recommendation:** applying 00069 resolves all nine rows at once. Do **not** hand-patch individual
constraints; the migration already contains the v3→v4 data conversion (`mpr_v3_to_v4`) and the
`rating_history` rewrite.

---

## 5. Match Status & Lifecycle

Live enum: `{open, full, in_progress, completed, cancelled, disputed, pending, confirmed, rejected, expired, declined}`.
Live `result_status`: `{pending, confirmed, disputed, under_review, rejected}`.

**Issues found:**

1. **`full` in default listing** — C-3 above.
2. **`getPlayerStats` hides non-confirmed history** — a player's activity view silently omits
   `pending`, `disputed`, `expired` and `cancelled` matches, so the count never reconciles with
   reality. Users will report "my matches disappeared".
3. **`updateMatchCapacity` counts removed participants** — the floor calculation includes rows with
   `left_at IS NOT NULL`, so a match where everyone has left still shows a non-zero floor and cannot be
   reduced to its true minimum.
4. **`hydrateMatches` status override** (`match-service.ts` 3060–3066) rewrites status client-side after
   hydration, which can disagree with the DB row and with the `full`/`open` listing logic.
5. **Dead enum states** — `in_progress`, `disputed`, `rejected`, `declined` have zero rows in production.
   Harmless, but worth a decision: keep for future use or document as reserved.

**Positive:** the guard machinery is solid. `guard_finished_match_participants()` blocks participant
mutation on finished matches, `trg_assert_league_single_pairing` enforces league integrity, and
`update_match_player_count()` keeps `current_players` in sync. The gaps are in the *application* layer
(C-5, and items 2–4 above), not the schema.

---

## 6. Security & Auth

### 6.1 What is genuinely good ✅

- **RLS is enabled on every table.** Verified live: `SELECT count(*) FROM pg_class WHERE relnamespace IN ('public','storage') AND relkind IN ('r','p') AND NOT relrowsecurity` → **0 rows**. 41 public tables + storage, all protected.
- **All 73 `SECURITY DEFINER` functions have `search_path` pinned** (verified via `proconfig`, the
  authoritative source — not the regex the audit script uses). `unpinned: 0`.
- **`player_ratings` RLS is correct:** public read; insert restricted to `user_id = auth.uid()`,
  `matches_played = 0`, and `current_rating IN (1500,2500,3000,3500,4500,5500)`. **No UPDATE or DELETE
  policy exists**, so authenticated users cannot tamper with ratings through the table directly.
- **`profiles` is fully locked** — zero grants to `anon` or `authenticated`.
- **`join_match` is not granted to `anon`** — only `authenticated` and `service_role`.
- **Role escalation is closed:** `assign_role` and `admin_approve_registration` are granted to
  `postgres` and `service_role` only. A user cannot grant themselves admin via RPC.
- **Well-guarded RPCs** (verified by reading the bodies): `confirm_match_result` (login + participant +
  not-self), `admin_resolve_match` (`has_role(v_uid,'admin')`), `resolve_match_dispute` (host-or-admin),
  `admin_approve_registration`, `assign_signup_role`.

### 6.2 What needs fixing ❌

| # | Issue | Severity |
|---|---|---|
| S-1 | Anonymous + authenticated EXECUTE on `mpr_set_player_rating`, `apply_match_rating_change`, `apply_match_rating_changes`, `award_match_exp` — **C-2** | 🔴 Critical |
| S-2 | No internal auth check inside those four functions, so the grant layer is the *only* defence | 🔴 Critical |
| S-3 | `match_participants` self-insert/update unscoped — **C-7** | 🔴 Critical |
| S-4 | `player_profiles` self-UPDATE unscoped — verified badge self-grant — **C-8** | 🟠 High |
| S-5 | No Content-Security-Policy header (`next.config.mjs:32-56` sets X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, HSTS — but no CSP) | 🟡 Medium |
| S-6 | No rate limiting on auth, match creation, result submission, or invites. The only throttles in the repo are the legacy MySQL password-reset path and the WhatsApp outbox daily caps. Brute-force and spam invites are cheap. | 🟡 Medium |
| S-7 | GOWA webhook secret accepted from `?secret=` **query string** (lands in access/proxy logs) and compared with plain `===`, not `timingSafeEqual` (`api/webhooks/gowa/route.ts:23-31`). A constant-time helper already exists at `src/lib/auth/cron.ts:23-26`. | 🟡 Medium |
| S-8 | 65 duplicate RLS policies (see §6.3) | 🟡 Medium |
| S-9 | No migration-tracking table — drift is invisible | 🟠 Medium |

**On S-8:** 65 policies are defined more than once across migrations; Postgres keeps the last. Examples:
`community_members.community_members_insert` defined **5 times**, `conversations.conversation members
can read` **3 times**, `storage.objects.avatars owner insert` **2 times**. This is not a security hole
(duplicates are harmless, last-wins) but it makes the policy set hard to reason about and to audit.
Worth a consolidation pass at a quiet time — **not** a launch blocker.

### 6.2b Two subagent findings that did NOT survive live verification

An independent static security review flagged two items from the repo migrations. **Both are false
positives against production** — verified by querying the live database and probing PostgREST with the
real anon key:

1. **"The `users` table is world-readable, exposing every user's email + WhatsApp number to anon."**
   The review traced policy `"Public can read users for player discovery" … USING (true)` from
   `00004_match_workflow.sql:286`. **That policy does not exist in production.** Live `users` policies
   are: `Admins can manage users` (`is_admin()`), `Users can view own profile`
   (`auth.uid() = id OR is_admin()`), `Users can update own profile`, `users can insert themselves`,
   `users can update themselves`. A later migration narrowed it and the static review missed that.

   Empirical proof — a real anon-key request:
   ```
   GET /rest/v1/users?select=id,email,phone,full_name   →  200, 0 rows
   GET /rest/v1/rating_history?select=...               →  200, 0 rows
   GET /rest/v1/public_players?select=user_id,display_name  →  200, rows (correct: no email/phone)
   ```
   `anon` *does* hold column-level SELECT grants on `email`/`phone`, but with no permissive SELECT
   policy RLS returns zero rows, so the grants are inert. **No leak.** Worth a hygiene pass to drop the
   unused column grants, but not a finding.

2. **"The legacy `public.profiles` table is still world-readable and still written by the signup trigger."**
   Verified: **the table does not exist in production** (`SELECT count(*) FROM pg_tables WHERE
   schemaname='public' AND tablename='profiles'` → `0`). Moot.

   This also resolves the review's own open question about whether migrations 00001–00003 (marked
   "stale, must NOT be run") left residue in the live schema. They did not.

> **Lesson for the process:** static review of migration files is necessary but not sufficient. Several
> findings in this audit could only be settled by querying the live database. Where the two disagree,
> **the live database wins.**

### 6.3 The `audit:rls` FAILs are script bugs, not real problems

`npm run audit:rls` exits 1 with two FAILs. **Both are false positives:**

1. **`public.migration_markers has no ENABLE ROW LEVEL SECURITY`** — the table **does not exist in
   production at all**. The script derives its table list from the migration *files*, so it is reporting
   on a table that was never created. Verified: `relation "public.migration_markers" does not exist`.
2. **`update_match_player_count() is SECURITY DEFINER without SET search_path = public`** — the function
   *does* pin the search path, to `search_path TO 'public', 'pg_temp'` (which is **stricter** than what
   the script asks for). The regex at `scripts/supabase/rls-audit.mjs:106` is
   `/SET\s+search_path\s*=\s*(public|'public')/i` — it requires `=` and does not accept `TO`.
   Every function created by the later migrations uses `TO`, so the check passes for old functions and
   fails for new ones. **The script is inverted: it flags the *better*-configured functions.**

   Fix: change the regex to `/SET\s+search_path\s+(?:TO|=)\s+(?:'?)public/i`, or better, query
   `proconfig` from `pg_proc` as done in this audit.

**Recommendation:** fix the script before the next release so `audit:rls` becomes a trustworthy green gate.
A gate that always fails gets ignored, and then the real problems get missed.

---

## 7. Mobile Usability

Audited at **375px** (iPhone SE / small Android) with Playwright across 9 public routes.

| Metric | Result |
|---|---|
| Horizontal overflow | ✅ **0px on all 9 routes** |
| Console errors | ✅ **none** |
| 404 resources | 🟡 1, on `/tournaments/daftar` |

**Assessment: mobile is the strongest part of the product.** No layout breakage, no overflow, no
JS errors. The single 404 on the tournament registration page is cosmetic but should be fixed before
launch since that is a conversion path.

Not verified: physical iOS Safari (safe-area insets, momentum scrolling, viewport unit behaviour),
real-device touch-target sizing, and production INP/TTFB.

---

## 8. Priorities

### 🔴 P0 — must fix before launch

| ID | Item | Effort | Status |
|---|---|---|---|
| P0-1 | **Apply migration 00069** (closes C-1, C-2, C-4's scale half, and the whole of §4) | S | ✅ Done (2026-12-08, prod) |
| P0-2 | **Scope `match_participants` self-insert/update** — prevent self-confirm + re-entry (C-7) | M | ✅ Done (INSERT 00074; UPDATE trigger 00078, prod) |
| P0-3 | **Exclude `full` from the default match listing** + add an opt-in filter (C-3) | M | ✅ Done (code, Phase C) |
| P0-4 | **Test-data cleanup T0→T1→T2** with a fresh backup (§2.5) | M | ✅ Done (T1+T2; T3/T4 executed in Phase H after owner approval) |
| P0-5 | **Fix `audit:rls` regex** so the gate is trustworthy (§6.3) | XS | ✅ Done |

### 🟠 P1 — should fix before launch

| ID | Item | Effort | Status |
|---|---|---|---|
| P1-1 | Guard `player_profiles.is_verified_player` against self-grant (C-8) | S | ✅ Done (00074, prod) |
| P1-2 | `join_match`: downgrade out-of-range players to a *request* instead of rejecting (C-4) | M | ✅ Done (00076, prod) |
| P1-3 | Lock `acceptParticipantRequest` — `SELECT … FOR UPDATE` on the match row (C-5) | S | ✅ Done (00077 trigger, prod) |
| P1-4 | Reconcile `MAX_OPEN_MATCH_CAPACITY` (200) with `matches_max_players_check` (16) (C-6) | S | ✅ Done (code, Phase E) |
| P1-5 | Fix `getPlayerStats` to show non-confirmed history | S | ✅ Done (code, Phase F) |
| P1-6 | Fix `updateMatchCapacity` floor (exclude `left_at IS NOT NULL`) | XS | ✅ Done (verified already fixed in code) |
| P1-7 | Restore `/host/matches` (currently 404) | S | ✅ Done (hub page, Phase F) |
| P1-8 | Format ratings as `3.500` in all ~13 places | M | ✅ Done (Phase F) |
| P1-9 | Fix the 6 stale unit tests (§3.1) | S | ✅ Done |
| P1-10 | Fix the 404 resource on `/tournaments/daftar` | XS | ✅ Done (redirect, Phase F) |
| P1-11 | Add CSP header; harden GOWA webhook secret (header + `timingSafeEqual`) (S-5, S-7) | S | ✅ Done (Phase F) |

### 🟡 P2 — post-launch

| ID | Item |
|---|---|
| P2-1 | Add a migration-tracking table so drift is visible (§6.2 S-9) |
| P2-2 | Consolidate the 65 duplicate RLS policies (§6.2 S-8) |
| P2-3 | Add rate limiting on auth / match creation / result submission / invites (S-6) |
| P2-4 | Resolve `hydrateMatches` client-side status override vs DB truth |
| P2-5 | Decide on the 4 dead enum states (`in_progress`, `disputed`, `rejected`, `declined`) |
| P2-6 | Set up a staging Supabase project for end-to-end testing (§3.3) |
| P2-7 | Verify Vercel cron schedule and email/WhatsApp delivery in production |
| P2-8 | Physical iOS Safari pass |
| P2-9 | Drop the inert anon column grants on `users.email`/`users.phone` (§6.2b) |
| P2-10 | Remove dead fallback path in `rating-service.ts:1403-1417` (can never succeed under RLS) |

### 🟢 P3 — nice to have

| ID | Item |
|---|---|
| P3-1 | Decide the fate of the 4 ambiguous `@makassar.id` accounts (ask the owner) |
| P3-2 | Remove dead code: `maxParticipantRows()`, stale README "+2 headroom" section |
| P3-3 | Node 22.x alignment — local is v20.12.0, `engines` requires 22.x, `nvm` not installed |
| P3-4 | Commit or gitignore the two untracked deck files |

---

## 9. Recommended Fix Sequence

Small, controlled phases. Each phase is independently shippable and reversible.

**Phase A — Trust the gates (no production writes)** ✅ complete — see §12
1. Fix `rls-audit.mjs` search_path regex (P0-5).
2. Fix or retire the 6 stale unit tests (P1-8).
3. Confirm `npm run typecheck` + `test:unit` + `audit:rls` all green.

**Phase B — Close the security holes (production DDL, reversible)** ✅ complete — see §12
4. Take the extended T0 backup (§2.4) and verify it round-trips.
5. Apply `00069_mpr_elo.sql` to production. This is one atomic migration that closes C-1, C-2 and the
   scale drift in §4 simultaneously.
6. Add a follow-up migration scoping `match_participants` INSERT/UPDATE (C-7) and guarding
   `player_profiles.is_verified_player` (C-8).
7. Re-run `audit:rls` and the §6.1 verification queries to confirm.

**Phase C — Listing correctness (code only)**
7. Exclude `full` from `getOpenMatches()`; add an opt-in "show full" filter (P0-3).
8. Add a regression test asserting `full` is absent from the default listing.

**Phase D — Data cleanup (production DML, needs approval)** ✅ complete (T1+T2) — see §12
9. Get explicit owner sign-off on the cleanup tier.
10. Run T1 → T2. Verify public pages. Stop and review before any T3/T4.

**Phase E — Match lifecycle hardening (code only)** ✅ complete (P1-1…P1-4, P1-6) — see §12
11. P1-1 through P1-6.

**Phase F — Presentation & remaining P1 (code only)** ✅ complete — see §12
12. P1-5 history, P1-7 `/host/matches`, P1-8 rating formatting, P1-10 the `/tournaments/daftar` 404, P1-11 CSP + GOWA webhook.

---

## 10. Launch Readiness Score

| Dimension | Weight | Score | Notes |
|---|---|---|---|
| Architecture & code quality | 15% | **90** | Clean layering, single source of truth for MPR, good guard functions. Typecheck clean. |
| Security & auth | 20% | **62** | RLS exemplary, but anonymous rating RPCs (C-2) are a real hole. |
| Data integrity | 15% | **55** | Migration drift (C-1), capacity races (C-5), constraint mismatch (C-6). |
| Functional completeness | 15% | **80** | Feature-complete; end-to-end flow unverified. |
| Mobile / UX | 10% | **88** | Best-in-class. 0px overflow, no console errors. |
| Test coverage | 10% | **70** | 531/537 passing; failures are stale, not product. |
| Operations & backup | 10% | **45** | No `pg_dump`, no `SUPABASE_DB_URL`, backup 8 days stale, no migration tracking. |
| **Weighted total** | | **68 / 100** | |

**Interpretation:** the product is good. The *operations* around it are not. Almost every point lost is
recoverable with a day of focused work, and most of it is one migration.

---

## 11. Verdict

# 🟡 CONDITIONAL GO — 68/100

**Launch is not blocked by the product. It is blocked by five things:**

1. **Migration 00069 is unapplied** → rating scale inconsistent across every layer. *(C-1, §4)*
2. **Any visitor can rewrite any player's rating** → a public-facing integrity hole. *(C-2, S-1)*
3. **Any player can self-join a match as *confirmed*, bypassing host approval** → the matchmaking
   roster is not trustworthy. *(C-7, S-3)*
4. **Test data is visible on the homepage, leaderboard and player directory** → first impression. *(§2.3)*
5. **`full` matches in the default listing** → core product rule violated. *(C-3)*

Fix those five (Phases B, C, D) and this becomes a **GO**.

> **Addendum (2026-12-08) — blocker status after Phases A–D:** **all five launch blockers are
> resolved.** 1–3: 00069 applied + rating RPC anon grants revoked; `match_participants` INSERT
> scoped + `is_verified_player` guarded (00074). 4: test-data cleanup T1+T2 executed (00075 +
> service-layer `is_dummy` filter + seed-match suppression). 5: `full` matches excluded from the
> default listing with an opt-in filter (Phase C).
>
> **Addendum (2026-12-08, phases E+F) — all P1 items closed:** capacity race backstop (00077),
> MPR range as recommendation (00076), player activity history, `/host/matches` hub, rating
> formatting `3.500` across all surfaces, `/tournaments/daftar` redirect, CSP header, GOWA webhook
> `timingSafeEqual`, and the C-7 UPDATE-policy scoping via trigger 00078 (self-confirm, re-entry,
> and `is_organizer` self-escalation all blocked; legitimate invite-response / re-request / cancel
> transitions preserved).
>
> **Addendum (2026-12-08, phase G) — S-2 closed:** all five rating RPCs revoked from
> `anon`/`authenticated` (00079); every rating write in `rating-service.ts` now goes through the
> service-role client. Verified: authenticated calls → `permission denied`; service path intact.
>
> **Addendum (2026-12-08, phase H) — T3/T4 + P3-1 executed on owner approval:** 47 dummy accounts
> and the 4 ambiguous `@makassar.id` accounts hard-deleted (fresh 51-table backup first); 161 test
> matches (all seed matches + all dummy-organized) removed; 80 real matches kept with zero orphaned
> references. P2 backlog now in progress. See §12.

> **Addendum (2026-12-08, phases I+J) — P2 quick wins + hardening round 2 selesai:** tracking
> migrasi + audit drift (`audit:migrations`, `audit:policies`, `audit:rls`), rekonsiliasi 68 policy
> yatim ke repo (00082, drift=0), pencabutan grant `anon` pada `users` (00080), rekonsiliasi status
> open/full pasca-hard-delete (00083, divergensi 12→0), pin `search_path` 8 fungsi SECURITY DEFINER +
> perbaikan rekursi policy `admin_users` (00084). **Satu blocker baru yang terverifikasi:** build
> Vercel produksi tertinggal dari branch `release/audit-2026-12` (produksi belum punya header CSP dan
> redirect `/tournaments/daftar` masih 404) — push + deploy owner adalah langkah wajib sebelum
> launch. Keputusan owner tersisa didaftar di §13.

> **Addendum (2026-12-08, phase K) — hard-delete akun tes atas persetujuan owner; LAUNCH EKSEKUSI:**
> 8 akun tes dihapus (Ryan Achmad, E2E organizer, Rekemon, admin.komunitas1-5) beserta 60 match,
> 5 komunitas, percakapan, rating, dan objek storage terkait — 0 orphan, 8 pengguna nyata tersisa,
> 20 match tersisa. Secret Vercel production terverifikasi lengkap. Push `0dd67f0` + `vercel --prod`
> (`dpl_D8ZEQhHGX6tjP4viRr4yX3CLFwEA`, READY) selesai; semua verifikasi pasca-deploy hijau
> (CSP aktif, redirect rute benar, halaman kunci 200). **Status: siap launch.**

**Do not launch before:** a verified backup exists, 00069 is applied and re-verified, the rating RPC
grants are revoked, `match_participants` RLS is scoped, and the cleanup tier is explicitly approved
by the owner. *(All database-side items above are now ✅ — see §12.)*

**Explicitly out of scope for this audit** (and therefore unverified): end-to-end user flow, email/WhatsApp
delivery, cron scheduling, production performance metrics, physical iOS Safari. These should be closed
out in Phase E/F or before launch — see §3.3.

---

## 12. Remediation Log

### Phase A — Trust the gates (no production writes) — ✅ complete

| Step | Result |
|---|---|
| Fix `rls-audit.mjs` search_path regex (P0-5) | `TO`/`=`, quoted/unquoted `pg_temp` now accepted; script runs clean |
| Fix 6 stale unit tests (P1-9) | Repointed to current API; `npm run test:unit` → **563/563 pass** |
| Gate confirmation | `typecheck` exit 0 · `test:unit` 563/563 · `audit:rls` exit 0, **0 FAIL / 0 WARN** |

### Phase B — Close the security holes (production DDL) — ✅ complete

| Step | Result |
|---|---|
| T0 backup (extended) | `scripts/supabase/backup-phaseB.mjs` → `backups/phaseB-2026-12-07T22-09-51-257Z/` (7 tables + schema snapshot: constraints + rating-function ACL). Round-trip verified. Gitignored. |
| Fix 00069 before applying | (a) `ENABLE ROW LEVEL SECURITY` on `migration_markers`; (b) v3→v4 conversion skips rows already at `rating_algorithm_version >= 4` (prevents double conversion, e.g. 3785→2892); (c) all 6 REVOKEs changed to `FROM PUBLIC, anon` — required because Supabase `ALTER DEFAULT PRIVILEGES` grants `anon=X` to every new function, so `FROM PUBLIC` alone would not close anon access. |
| Apply 00069 (2468ms) | v4 constraints present, v3 gone, `current_rating` default = 1000, all 65 rows now `rating_algorithm_version=4`, range 782–4750, `migration_markers` row inserted. `anon` EXECUTE = **false** on all 4 rating RPCs; `authenticated` EXECUTE = true (retained deliberately — app calls these RPCs via user client when `asAdmin` false, `rating-service.ts:1028,1039,1365`). |
| 00074 security hardening (1130ms) | `match_participants` INSERT policy scoped to self/pending/non-organizer (`(SELECT auth.uid())` per codebase convention); `guard_verified_player()` BEFORE UPDATE trigger on `player_profiles` (mirrors `guard_role_column` pattern — only `postgres`/`supabase_admin`/`service_role` may change `is_verified_player`; app never writes it from user clients, so no path breaks); `award_match_exp` anon EXECUTE revoked. |
| Re-verification | `audit:rls` 0 FAIL / 0 WARN / exit 0 (78 migrations, 110 policies) · anon REST probes all 200: `public_players`, `matches`, `player_ratings` return rows; `users` 0 rows for anon — **app verified working after all changes**. |

### Phase C — Listing correctness (code only) — ✅ complete

| Step | Result |
|---|---|
| Exclude `full` from `getOpenMatches()` (C-3/P0-3) | Filtering done **after** hydration on *effective* status (not the stored status): `hydrateMatches` recomputes `full`↔`open` from the confirmed roster, so filtering at the DB level would hide a stored-`full` match that has since freed a slot. New pure module `src/lib/matches/listing-core.mjs` (`isInAvailableListing` / `filterAvailableListing`). |
| Opt-in "show full" filter | `OpenMatchFilters.includeFull`; `/matches` page reads `?includeFull=1` and renders a "Tampilkan yang penuh" checkbox in `FilterForm` (mobile + desktop). Default off. `/api/matches` GET inherits the default-exclusion (no frontend consumer found in `src`). |
| Unaffected surfaces | Home schedule (`selectScheduleCards`, labelled "Penuh"), `/matches/mine`, host management, history/activity — all use separate queries, untouched. |
| Regression test | `scripts/unit/match-listing-visibility.test.mjs` — 5 tests (runtime predicate + source wiring locks). Suite: **568/568 pass**, typecheck 0, `audit:rls` 0 FAIL/0 WARN. |

### Phase D — Data cleanup (production DML) — ✅ complete (T1+T2)

| Step | Result |
|---|---|
| Fresh T0 backup | `backups/phaseB-2026-12-07T22-47-26-004Z/` (7 tables incl. `users`, `player_profiles`, `rating_history`). |
| T1 — flag, don't delete | `00075_cleanup_dummy_flags.sql` (applied, 1009ms): 22 pattern-matched test accounts (`demo.player.*` ×11, `playerN@gmail.com` ×10, `test.dummy.auth@matchpoin.id`) flagged `is_dummy=true` in **both** `users` and `player_profiles`. Result: 47 dummy / 18 real, flags consistent across both tables. Protected accounts untouched (aabdiar, matchpoin.id admin, 5 `admin.komunitas*` hosts, 4 ambiguous `@makassar.id`). |
| T1 — hide from public surfaces | Service-layer filter `is_dummy=false` in `applyPublicPlayerFilters` (covers `/players` directory, `/leaderboard`, chat search — COUNT and page reads stay consistent) + `/players/[id]` detail lookup. Internal lookups (match-card names, result snapshots) deliberately **not** filtered so history stays readable. Verified live via anon PostgREST: `public_players?is_dummy=eq.false` → 17 public real players. |
| T2 — suppress test matches | No DB change needed: seed matches are already marked `metadata.seed='dummy'` (00039). Of the 168 test-derived matches only **1** was still upcoming+open (organizer `dummy-andi.pratama`); the rest are past → history only. Code: `isSeedMatch`/`filterSeedMatches` in `listing-core.mjs`; applied in `getOpenMatches` (before hydration) and `selectScheduleCards` (home beranda). Host management / history / player activity untouched. |
| Gates | typecheck 0 · unit tests **575/575** · `audit:rls` 0 FAIL/0 WARN · production build exit 0. |

### Phase E — Match lifecycle hardening (production DDL + code) — ✅ complete

| Step | Result |
|---|---|
| P1-2 / C-4 — MPR range is a recommendation | `00076_fix_join_match_rating_range.sql` (applied, 1006ms): `join_match` no longer rejects out-of-range players with `reason='rating_range'`; they submit a pending request like anyone else. Success response carries an informative `out_of_rating_range` flag (client ignores it for now). Fallback `max_rating` synced 9999 → 4999 (official 0–4.999 scale). `FOR UPDATE` match-row lock and all capacity checks retained. Verified: gate gone, flag present, grants `anon=false`/`authenticated=true`. |
| P1-3 / C-5 — capacity race | `00077_guard_participant_capacity.sql` (applied, 936ms): new `BEFORE INSERT OR UPDATE` trigger on `match_participants` takes `FOR UPDATE` on the match row, counts confirmed active players with the exact same logic as the AFTER `update_match_player_count` trigger, and rejects over-capacity confirms with `'Slot pertandingan sudah penuh.'` (ERRCODE 23514). Skips organizer rows, non-confirmed transitions, inactive rows, and already-confirmed rows — it can only fire when a legitimate path would have been rejected anyway. Lock order (match → participants) matches `join_match`, so no deadlock. Rolled-back scenario test: first confirm passes, second rejected with the friendly message, pending insert and pending→rejected transition unaffected; no residue. |
| P1-4 / C-6 — capacity constant | `MAX_OPEN_MATCH_CAPACITY` 200 → 16, aligned with DB `matches_max_players_check` (2–16); over-capacity edits now fail in the app with a friendly message instead of a raw constraint violation. |
| P1-6 — `updateMatchCapacity` floor | Verified already fixed in current code (roster filter excludes `left_at !== null`, ~line 1988). No change needed. |
| Gates | typecheck 0 · unit tests **575/575** · `audit:rls` 0 FAIL/0 WARN (81 migrations) · production build exit 0. |

### Phase F — Presentation & remaining P1 (code only) — ✅ complete

| Step | Result |
|---|---|
| P1-5 — player activity history | `getPlayerStats` statistik (menang/kalah/win rate) tetap hanya terkonfirmasi, tetapi daftar aktivitas (`recentMatches`) kini dibangun dari **seluruh** riwayat termasuk pending/disputed/cancelled/expired — UI sudah merender entri non-menang/kalah dengan badge "Pending"/"—". Test regresi ditambahkan. |
| P1-7 — `/host/matches` 404 | Route belum pernah ada di repo (dicek via git history). Dibuat hub `/host/matches` (guard `requirePageHost`) yang menautkan tiga alat host yang sudah ada (buat pertandingan, mexicano, catat hasil) + tautan ke `/matches/mine`. |
| P1-8 — format rating `3.500` | `formatRatingValue` (sumber kebenaran nama pemain) kini mengembalikan string berpemisah ribuan id-ID, deterministik tanpa ICU. Mengikuti ke seluruh permukaan via `PlayerName`/`formatPlayerName` (kartu pertandingan,leaderboard, chat, invite panel, member manager, dll.). Direct render diperbaiki satu per satu: leaderboard (2), match-invite-panel (3), match-community-add-panel, match-detail-client, match-wizard, match-rotation-panel, communities/[id], admin settings, admin mysql manage-actions, `ratingRangeLabel` di `home-schedule-core` **dan** `challenge-core` (dipakai halaman /matches), reason string di `match-service`. Semua test format lama diperbarui. |
| P1-10 — `/tournaments/daftar` 404 | Route kanonik `/tournament/daftar` terverifikasi hidup tanpa 404 resource (browser Playwright). Yang 404 adalah URL jamak. Ditambahkan redirect `/tournaments/daftar` → `/tournament/daftar` di `next.config.mjs` mengikuti pola redirect yang ada. |
| P1-11 / S-5 — CSP | Header `Content-Security-Policy` ditambahkan: `default-src 'self'`, script/style `unsafe-inline` (Next.js App Router; upgrade path: nonce), `connect-src` mengizinkan Supabase REST/Auth + Realtime `wss://*.supabase.co` (chat memakai realtime channel), `img-src 'self' data: blob: https:` (avatar OAuth + Supabase storage + object URL), `frame-ancestors 'none'`, `object-src 'none'`. Dev mendapat `unsafe-eval` untuk React Refresh. |
| P1-11 / S-7 — GOWA webhook | `verifySecret` kini memakai `timingSafeEqual` (helper `safeEquals` lokal); header `x-webhook-secret`/`Authorization: Bearer` diprioritaskan atas query string `?secret=` (yang terekam di access log) namun query string tetap diterima demi kompatibilitas GOWA. |
| P0-2 / C-7 — scope UPDATE peserta | `00078_guard_participant_self_update.sql` (applied, 836ms): trigger `BEFORE UPDATE` menutup tiga exploit C-7 — self-confirm (`pending→confirmed`), re-entry setelah dihapus (`cancelled/rejected→confirmed`), dan self-escalate `is_organizer`. Transisi sah dipertahankan: `invited→confirmed/declined/expired` (tanggapan undangan), `pending→cancelled` (batalkan permohonan), non-aktif→`pending` (ajukan ulang via `join_match`), tanpa perubahan status. service_role (auth.uid() NULL) dan jalur organizer tidak terpengaruh; `leave_match` memakai DELETE. Uji rollback 7 skenario: semua lolos. |
| Gates | typecheck 0 · unit tests **576/576** · `audit:rls` 0 FAIL/0 WARN (82 migrations) · production build exit 0 · CSP diverifikasi terhadap server lokal (beranda, /matches, /leaderboard bebas error CSP; format rating `4.750`/`1.343` terkonfirmasi hidup). |

### Fase G — S-2: RPC rating ditutup dari klien pengguna (2026-12-08)

| Item | Detail |
|---|---|
| S-2 — RPC rating tanpa cek auth | Verifikasi produksi: kelima RPC rating (`mpr_set_player_rating`, `apply_match_rating_change`, `apply_match_rating_changes`, `award_match_exp`, `mpr_recalculate_player_history`) ber-`SECURITY DEFINER`, **tanpa** pemeriksaan `auth.uid()` internal, dan EXECUTE terbuka untuk `authenticated`. Klien pengguna mana pun bisa memanggilnya langsung dan menulis ulang MPR/EXP pemain lain (rls tidak melindungi karena fungsi berjalan sebagai definer). Catatan koreksi: `player_ratings` **tidak pernah** punya policy UPDATE — kebocorannya murni lewat grant RPC. |
| Perbaikan kode — `rating-service.ts` | Semua **tulis** rating kini lewat `writer = createAdminClient() ?? supabase`: `apply_match_rating_changes` (batch), fallback insert `rating_history` + update `player_ratings`, `mpr_recalculate_player_history`, dan fallback `mpr_set_player_rating`. Klien pengguna tetap dipakai untuk baca (konteks match, riwayat) — tidak ada perubahan perilaku baca. Jalur yang sudah memakai admin client (submit asAdmin, bulk confirm, admin resolve) tidak berubah. |
| Perbaikan DB — `00079_revoke_rating_rpc_executes.sql` | (applied, 775ms) `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` + `GRANT ... TO service_role` untuk kelima RPC. Komentar migrasi mewajibkan RPC rating masa depan mencabut grant default-privileges secara eksplisit atau memuat cek `auth.uid()` internal. |
| Verifikasi | Grants pasca-migrasi: `anon=0/5`, `authenticated=0/5`, `service_role=5/5`. Uji exploit `SET ROLE authenticated` + JWT claims: kelima RPC → `permission denied` (DITOLAK-OK). Jalur server (tanpa SET ROLE) tetap `LOLOS`. |
| Gates | typecheck 0 · unit tests **576/576** · `audit:rls` 0 FAIL/0 WARN (83 migrations) · production build exit 0. |

### Fase H — T3/T4 + P3-1: hard delete data tes (2026-12-08)

Owner menyetujui: hapus permanen 47 akun dummy (T3+T4 — set pola `demo.player.*`/`playerN@gmail.com` merupakan subset), 4 akun ambigu `@makassar.id` (P3-1: Rizky Tennis, Nurul Hidayah, Fauzan Rahman, Dian Sastrowardoyo), dan start backlog P2.

| Langkah | Detail |
|---|---|
| Backup baru | `scripts/supabase/backup-harddelete.mjs`: 51 tabel (semua tabel ber-FK ke `users`/`matches` + `leaderboards` + view `public_players`) + subset 51 baris `auth.users` → `backups/harddelete-2026-12-08T02-25-12-437Z/`. Jumlah baris terverifikasi sama dengan baseline produksi (users 65, matches 241, participants 611, ratings 65, history 405, results 192). |
| pra-analisis | 160 match seed (`metadata.seed='dummy'`) ⊂ 161 match ber-organizer dummy → union 161 dihapus, 80 dipertahankan. 0 match tersisa tanpa peserta nyata. Blocker RESTRICT: 0 percakapan, 0 hasil pertandingan, 0 turnamen; hanya 3 baris `tournament_registration_audit_logs` dihapus dulu. `rating_history` tidak punya FK ke `matches` dan 0 baris pengguna nyata menunjuk match yang dihapus → MPR pemain nyata tidak terdistorsi. |
| Eksekusi (satu transaksi) | (1) 3 baris audit log; (2) 161 match (cascade ke peserta/hasil/undangan/EXP terkait); (3) 51 baris `auth.users`; (4) 51 baris `public.users` (cascade ke seluruh child; kolom reviewer SET NULL otomatis). Trigger pemicu tidak menghalangi (semua guard BEFORE INSERT/UPDATE). |
| Hasil | users 65→14 · matches 241→80 · participants 611→204 · player_ratings 65→14 · rating_history 405→65 · match_results 192→33 · auth.users →16. **0 orphan** di semua tabel (rating_history, participants, results, ratings). |
| Verifikasi | 0 match seed tersisa; 0 match tanpa organizer aktif yang yatim (22 match "tanpa baris organizer aktif" adalah bentuk data lama — organizer hanya lewat kolom `matches.organizer_id`, sudah begitu sejak sebelum delete, dibuktikan dari backup). Rekemon (`rekemondasiguesthouse@gmail.com`, dibuat 25 Nov) bukan anggota P3-1 (audit §2.3: 4 akun = Rizky/Nurul/Fauzan/Dian) → tidak disentuh. |
| Catatan pemulihan | Restore point: `backups/harddelete-2026-12-08T02-25-12-437Z/` (gitignored). Urutan pulih: `users` dulu lalu child; akun login dari `auth-users-targets.json`. |

### Fase I — P2 quick wins: tracking migrasi, rekonsiliasi policy, column grants (2026-12-08)

Owner meminta backlog P2 dikerjakan sekarang. Quick wins diselesaikan lebih dulu:

| Item | Detail |
|---|---|
| P2-1 / S-9 — tracking migrasi | `00081_migration_tracking.sql` (applied): tabel `public.schema_migrations` (id, name, content_hash, applied_at, source; RLS tanpa policy = internal). `migration_markers` ad-hoc Fase B dipindah + dihapus. `scripts/supabase/migration-drift.mjs` (`npm run audit:migrations`): membandingkan 85 file repo vs tabel — untracked/ghost/hash-mismatch/collision. Backfill 85 baris (provenance eksplisit: `backfill-assumed-2026-12-08` vs `applied-2026-12-08`). Collision 00065 & 00072 terdeteksi sebagai peringatan. Status: BERSIH. |
| P2-2 / S-8 — rekonsiliasi policy | `scripts/supabase/policy-audit.mjs` (`npm run audit:policies`): parser 85 file migrasi + pembanding definisi live (pg_get_expr) vs definisi repo terakhir dengan normalisasi kanonik (schema prefix, cast, bentuk auth.uid(), kurung pembungkus, IN→ANY, whitespace). Temuan: 151 policy hidup, 68 di antaranya **tidak punya sumber di repo** (dibuat langsung di luar disiplin migrasi; 1 di antaranya korban name-collision: "Admins can manage members" di-DROP 00068 di `community_members` padahal yang hidup di `conversation_members`). `00082_reconcile_live_policies.sql` (applied, 1262ms+1047ms): 68 policy dibuat ulang sebagai DDL mekanis dari produksi (DROP+CREATE definisi identik, satu transaksi) — repo kini sumber kebenaran. 61 panggilan `auth.uid()` telanjang dibungkus `(select auth.uid())` (pola best practice Supabase; semantik identik) sehingga `audit:rls` kembali 0 WARN. Status: drift=0, semua policy terlacak. |
| P2-9 — column grants inert | Verifikasi mengoreksi temuan audit: `pg_attribute.attacl` email/phone = NULL — yang tercatat di `column_privileges` hanyalah proyeksi tabel-grant per kolom. `00080_drop_inert_user_column_grants.sql` (applied): `REVOKE SELECT, INSERT, UPDATE, DELETE, REFERENCES ON users FROM anon` (inert — RLS menihilkan; discovery via view `public_players`) + `REVOKE TRUNCATE, TRIGGER ON users FROM anon, authenticated`. Grants authenticated DIPERTAHANKAN (dipakai nyata: profil diri, onboarding `ensurePlayerRecordsWithClient` di browser). Verifikasi: anon GET /rest/v1/users → 401 (sebelumnya 200-0-baris); public_players tetap 200. |
| P2-4 — status override vs DB | Divergensi terukur pasca Fase H: 12 match `full` ber-slot terbuka (akibat hard-delete peserta dummy). `00083_reconcile_match_status_open_full.sql` (applied, 1396ms): membalik hanya baris yang benar-benar divergen (open↔full, penghitungan sama dengan trigger 00077, hanya match tanpa hasil, idempoten). Hasil: divergensi 12→0; 12 baris `audit_logs.status_changed` tertelusur. Override tampilan `buildMatchDetail` SENGAJA dipertahankan sebagai pengaman race (confirm → update status) dan listing Phase C memang memakai status efektif — kini DB dan tampilan sepakat. |
| Gates | typecheck 0 · unit **576/576** · `audit:rls` 0 FAIL/0 WARN (86 migrations) · `audit:migrations` BERSIH · `audit:policies` drift=0 · production build exit 0. |

### Fase J — Verifikasi lanjutan + hardening round 2 (2026-12-08, sesi lanjutan)

Verifikasi menyeluruh pasca Fase I (semua read-only kecuali 00084) plus dua temuan baru yang diperbaiki.

| Item | Detail |
|---|---|
| Verifikasi state produksi | v4 penuh terpasang: `chk_player_ratings_current_v4` ada, v3 hilang, default `1000`, clamp RPC `GREATEST(0, LEAST(4999,…))`, semua 14 baris `rating_algorithm_version=4`. `mpr_v3_to_v4()` absen **by design** (helper konversi sekali pakai, di-drop di akhir 00069 baris 999). Tracking `schema_migrations` 87→88 baris, drift BERSIH. RLS 42/42 tabel aktif; 4 tabel RLS tanpa policy (`match_status_audit_logs`, `rbac_security_state`, `schema_migrations`, `whatsapp_outbox`) = deny-all internal, benar. 0 orphan di semua tabel FK; 0 duplikat results/ratings/email. |
| Temuan baru — rekursi policy `admin_users` | Policy `"Super admins can manage admin users"` merujuk tabelnya sendiri di qual → `infinite recursion detected in policy` (HTTP 500, code 42P17) untuk klien apa pun: terverifikasi `anon GET /rest/v1/admin_users` → 500. Tabel legacy 0 baris, tak dipakai kode aplikasi (backfill ke `user_roles` sejak 00013), tapi masih dirujuk `approve_walkover` + `is_admin_or_moderator` → tabel dipertahankan, policy diperbaiki. |
| Temuan baru — 8 SECURITY DEFINER tanpa `search_path` | `are_users_blocked`, `get_user_city`, `is_admin_or_moderator`, `is_community_admin(uuid)`, `is_community_member(uuid)`, `is_match_organizer(uuid)`, `is_match_participant(uuid)`, `is_owner(uuid)` — semua tanpa pin (pola S-4). |
| `00084_security_hardening_searchpath_adminusers.sql` (applied, 1279ms) | (1) `ALTER FUNCTION … SET search_path = public, pg_temp` untuk kedelapan fungsi — semantik identik, resolusi nama diketatkan. (2) Helper `public.is_active_super_admin()` (SECURITY DEFINER, search_path pin, tanpa argumen, hanya baca) menggantikan qual rekursif. Verifikasi: definer tanpa search_path = **0**; `anon GET /rest/v1/admin_users` → **200 `[]`** (sebelumnya 500); policy hidup sesuai repo. |
| Verifikasi storage/klien | Anon upload ke `avatars`/`match-results`/`match-proofs` → 403 RLS (ditolak; policy INSERT hanya `authenticated` dengan batas mime/ukuran). Anon list `avatars` → boleh (bucket publik by design). Anon list `match-proofs` → 0 baris (privat). Anon `GET /rest/v1/users` → 401; `GET /rest/v1/matches` → 200; `player_ratings` publik by design (policy `qual=true`). RPC `leave_match` tanpa JWT → pesan ramah "Anda harus masuk." (guard internal OK). |
| Verifikasi situs live | `/`, `/matches`, `/leaderboard`, `/players` → 200. Header: HSTS preload, `X-Frame-Options: DENY`, nosniff, Referrer-Policy, Permissions-Policy — **tetapi TIDAK ADA `Content-Security-Policy` di produksi** padahal Fase F menambahkannya di kode; `/tournaments/daftar` masih 404 di produksi padahal redirect Fase F sudah di kode. Kesimpulan: **build Vercel produksi tertinggal** dari branch `release/audit-2026-12` (belum di-push/di-deploy). TTFB 2,3–2,9 dtk (cold start sin1, `X-Vercel-Cache: MISS`) — pantau, bukan blocker. |
| Temuan baru — starting level bisa dipasung sendiri sampai 3750 | `/api/profile/starting-level` masih menerima level legacy `upper-intermediate` (3750). Kasus nyata: akun "Rekemon" (guesthouse, akun tes) memakai 3750 dengan 0 pertandingan — puncak leaderboard. Guard sekali-pass + `matches_played=0` bekerja, tapi plafonnya terlalu tinggi. Rekomendasi P2: batasi pilihan mandiri ke intermediate (3500), sisakan 3750/4000 untuk kalibrasi admin. (Rekemon sendiri sudah masuk daftar keputusan owner — lihat §13.) |
| Temuan baru — sisa data tes & lifecycle | (a) 2 `auth.users` tanpa profil: `ryanachmad@gmail.com` (unconfirmed, 13 Nov) + `kilo.e2e.organizer…@example.com` (akun E2E). (b) 5 match `confirmed` dengan `match_date` lewat >7 hari (22–30 Nov) + 1 `pending` (7 Des) + 3 `expired` — tidak ada cron yang menutup match lama; cron hanya auto-confirm & expire-challenge. (c) 8 baris `match_participants` aktif (`left_at IS NULL`) di match cancelled/expired — kosmetik. (d) `whatsapp_outbox`: 3 `failed` (http-400, 3 attempts) + 2 `queued` (attempts 0; cron harian 03:00 UTC). http-400 = penolakan API GOWA — butuh akses owner untuk diagnosis. (e) 5 akun `admin.komunitas1-5` (Host) + 5 turnamen "Season 1" Nov + 5 liga kosong — artefak seeding; butuh keputusan owner (lihat §13). |
| Temuan baru — minor | `/api/health` mengekspos env app + status konfigurasi (info leak kecil). CI (`.github/workflows/ci.yml`) hanya typecheck+lint+build — tidak menjalankan unit test/audit migrasi. Tidak ada rate limiting di `/api/*` (sudah tercatat P2-3). `manifest.webmanifest` hidup (404 sebelumnya hanya karena salah uji path `.json`). kode mysql mati terkonfirmasi (33 alias route + ~25 halaman redirect + `src/lib/mysql` tanpa importer runtime; `mysql2` masih di package.json) — penghapusan ditunda ke backlog. |
| Gates | typecheck 0 · unit **576/576** · `audit:rls` 0 FAIL/0 WARN (88 migrations, 73 definer functions) · `audit:migrations` BERSIH (88 tracked) · `audit:policies` drift=0 · build: `build8` exit 0 masih sah (tidak ada perubahan `src` sejak; rebuild tertunda karena dev server `next dev --turbo` user mengunci `.next` — EPERM lingkungan, bukan kode). |

### Fase K — Hard-delete akun tes untuk launch (2026-12-08, keputusan owner)

Owner: *"hapus semua akun tes, kita siap launching — perbaikan semua yang kritis — commit, push, deploy."*

| Langkah | Detail |
|---|---|
| Target (8 akun) | `ryanachmad@gmail.com` (auth-only, unconfirmed), `kilo.e2e.organizer…@example.com` (auth-only E2E), **Rekemon** (`rekemondasiguesthouse@gmail.com`, MPR 3750/0 match), `admin.komunitas1-5@gmail.com` (Admin IKA17, CTM ADM, Admin Komunitas 3/4/5 — dibuat serentak 27 Nov 22:22, Host role, 5 komunitas, 30+ match tes). |
| Pra-analisis | Dependensi dipetakan penuh: 60 match diorganisasi target (28 confirmed, 27 open, 3 expired, 1 full, 1 pending); 5 komunitas ber-admin target (komunitas ke-6 "Tennis Karbos" di-admin user nyata → dipertahankan); 4 percakapan (3 DM + 1 match chat); 2 baris `tournament_registration_audit_logs` (RESTRICT `actor_id`); 0 match yang dipertahankan berada di komunitas target; 0 `match_results` dengan `submitted_by`/`resolved_by` target. `public.users.id → auth.users.id` = **CASCADE** → hapus auth meruntuhkan seluruh rantai. |
| Backup baru | `backups/harddelete-2026-12-08T03-29-54-449Z/` (51 tabel) + `auth-users-test-accounts.json` (8 baris auth target; subset auth backup utama kosong karena filter pola Fase H sudah tidak ada yang cocok — ditulis manual sebelum delete). |
| Eksekusi | (1) 4 percakapan + (2) 60 match + (3) 5 komunitas — commit terpisah (catatan operasional:Management API mengeksekusi tiap POST secara otonom; `BEGIN`/`COMMIT` terpisah tidak shared — statement penghapus berikutnya harus satu POST multi-statement). (4) 2 audit-log + 8 `auth.users` dalam satu transaksi multi-statement → CASCADE ke `public.users` + seluruh child. **0 orphan** pasca-delete (participants, results, ratings, conversation members, community members, user_roles, host_applications). |
| Hasil | users 14→**8** (semua nyata: aabdiar, Syauqi, matchpoin.id, digiteks, Bumi Tennis, Ahmad Faisal Qayyum, Uni Bosar, Rusdi Nur) · auth.users 16→8 · matches 80→**20** · participants 204→28 · communities 6→**1** · conversations 10→**4** · ratings 14→8 · results 33→4. `rating_history` 34 baris tersisa, 26 menunjuk match yang dihapus (tanpa FK ke matches — pola sama dengan Fase H; tak terlihat oleh UI karena join ke matches gagal; recalculation RPC aman). |
| Cleanup tambahan | 2 percakapan probe yatim ("probe svc", "probe minimal" — member 0) dihapus. Storage `avatars`: 6 objek yatim/tes dihapus (2 avatar akun tes, 1 avatar `9a8b56ca` era Fase H, 1 `hack.png` placeholder, 2 avatar `cc4846d9`/`ef34c840` era Fase H) → tersisa hanya folder 3 user nyata. |
| Verifikasi pasca | Situs live semua 200 (`/`, `/matches`, `/leaderboard`, `/players`, `/communities`) dengan data baru. Secret Vercel production terverifikasi lengkap: `CRON_SECRET`, `GOWA_WEBHOOK_SECRET`, `GOWA_BASIC_AUTH`, `GOWA_ENABLED`, `GOWA_BASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (SMTP tidak diperlukan — `forgot-password` memakai `supabase.auth.resetPasswordForEmail`; `WHATSAPP_API_*` alternatif opsional; `GOOGLE_MAPS_API_KEY` opsional dengan fallback OSM). |
| Gate | typecheck 0 · unit 576/576 · `audit:migrations` BERSIH · `audit:policies` drift=0. |
| Deploy & verifikasi | Push `d98c0f2..0dd67f0` ke `origin/release/audit-2026-12` ✅ · `vercel --prod` deploy `dpl_D8ZEQhHGX6tjP4viRr4yX3CLFwEA` READY, di-alias ke `https://matchpoin.web.id` ✅. Verifikasi pasca-deploy: header **CSP ADA** (build baru aktif — blocker Fase J tertutup) · `/tournaments/daftar` → **307** ke `/tournament/daftar` (200) · `/tournaments` → 307 ke `/tournament` (200) · `/host/matches` → 307 ke login (route hidup, auth-gated) · `/`, `/matches`, `/leaderboard`, `/players`, `/communities`, `/login`, `/forgot-password`, profil `/players/725d4c8c…` semua **200** · format rating id-ID (`3.500`) terkode di `formatRatingValue`/`toLocaleString("id-ID")` pada build baru · meta deskripsi skala resmi "0-4.999" tampil. |

### Fase L — Cleanup data tes pasca-audit Phase 1 (2026-12-08, eksekusi "ok jalankan")

Audit read-only Phase 1 (laporan terpisah, 0 temuan Critical/High) menemukan 8 match era tes yang tersisa diorganisasi akun tim nyata + artefak storage. Owner menyetujui eksekusi.

| Langkah | Detail |
|---|---|
| Pra-analisis | Semua FK ke `matches` = CASCADE/SET NULL (8 tabel anak) → hapus match aman dalam satu transaksi. Dependensi target: 13 peserta, 4 hasil, 8 `match_exp_awards`. Fungsi rekalkulasi tersedia: `mpr_recalculate_all_players()` (rebuild deterministik dari `rating_history`, k=130 v4; peak tidak pernah turun). |
| Backup baru | `backups/harddelete-2026-12-08T04-04-26-767Z/` (51 tabel). |
| Eksekusi DB | Satu transaksi: `DELETE` 8 match ("Tes", "Gas1", "Gas2", "asd", "asdasd", "abc", 2× "E2E-Open-…") + `UPDATE rating_history SET reversed_at=now()` untuk 8 baris riwayatnya (soft-reverse, immutable-safe). Hasil: matches 20→**12** (semua nyata), results 4→**0**, participants 28→15, `hist_reversed` 8. **Match `confirmed` dengan tanggal lewat: 4→0** — item §13 lama tertutup otomatis. |
| Rekalibrasi rating | `mpr_recalculate_all_players()` memproses 8 pemain. Diff vs snapshot: digiteks 2412→2500, matchpoin.id 2506→2500, Syauqi 2374→2500 (ketiganya valid_match 2→0 — semua matchnya tes); aabdiar 1642→**1880** (valid 10→8; 8 baris yatim Fase H/K dipertahankan sesuai keputusan KEEP audit); 4 pemain lain TIDAK berubah (rekalkulasi deterministik tanpa efek samping). |
| Storage | 30 objek yatim dihapus via exact-path DELETE (API list prefix "" hanya mengembalikan folder marker — harus path persis dari `storage.objects`): 25 `match-proofs` + 3 `match-results` (induk match terhapus) + 2 `community-logos` (komunitas terhapus; logo Tennis Karbos dipertahankan). Sisa: 1 proof (match hidup `d2a89ac5`), 1 logo, avatars hanya folder 3 user nyata. **0 yatim.** |
| Verifikasi | Situs semua 200 (`/`, `/matches`, `/leaderboard`, `/players`, `/communities`). Leaderboard final: Bumi Tennis 3373 · digiteks/matchpoin.id/Syauqi 2500 (0 match valid) · Ahmad Faisal Qayyum 2247 · aabdiar 1880 · Rusdi Nur/Uni Bosar 1000. |
| Sisa keputusan owner | 5 turnamen "Season 1" + 5 liga "Q1 2027" kosong (belum disentuh); 26 baris `rating_history` yatim Fase H/K (KEEP — memengaruhi rating aabdiar/Ahmad Faisal/Bumi Tennis). Rate limiting, OG image, error monitoring/analytics → dieksekusi Fase M. |

### Fase M — Temuan Medium audit Phase 1: rate limiting, OG image, error monitoring/analytics (2026-12-08, eksekusi owner)

| Langkah | Detail |
|---|---|
| Migrasi `00085_platform_hardening.sql` | Diterapkan live + tercatat di `schema_migrations` (89 baris, drift BERSIH). Tiga tabel service-role-only (RLS aktif tanpa policy; grant anon/authenticated dicabut eksplisit — pola 00079/00080): `rate_limits` (counter fixed-window + RPC `check_rate_limit` SECURITY DEFINER, search_path pinned), `app_errors` (persistensi error server), `analytics_events` (event produk). Dua trigger AFTER INSERT: `analytics_user_signup` (public.users) dan `analytics_host_created` (public.community_hosts) — menangkap signup + semua jalur pembuatan host tanpa ubah kode auth/service. Probe live: `check_rate_limit` limit 2 → `true, true, false` ✅; kedua trigger terpasang ✅. |
| Rate limiting (8 route) | `src/lib/rate-limit.ts` (RPC-based, fail-open — limiter rusak tidak mematikan aplikasi; 429 + `Retry-After`). Dipasang: join match 10/10 mnt · buat match (kedua route) 5/10 mnt (satu namespace `match-create:`) · kirim chat 20/mnt · pengajuan host 10/10 mnt · daftar turnamen 5/10 mnt · referral-join 10/10 mnt · tes WhatsApp admin 10/mnt. Route GET/publik dan cron tidak dibatasi. |
| OG image (WhatsApp preview) | `public/og-image.png` 1200×630 (brand navy + bola tenis + badge "MPR 0 - 4.999"), dirender via System.Drawing. `src/app/layout.tsx`: `openGraph.images` + `twitter.images` kini terisi — tautan matchpoin.web.id yang dibagikan ke WhatsApp/Telegram/X menampilkan kartu bergambar. |
| Error monitoring + analytics | `logError()` (server) kini fire-and-forget persist ke `app_errors` via `src/lib/error-reporting.ts` (tidak pernah melempar; pesan dipotong 500 char, context di-JSON-safe). `src/lib/analytics.ts` `trackEvent()` dipakai di: `match_created` (2 route pembuatan match) dan `score_confirmed` (route confirm hasil). Signup + host via trigger DB. Aggregate: `SELECT event, count(*) FROM public.analytics_events GROUP BY event;` |
| Verifikasi | typecheck 0 error · unit **576/576** · `audit:rls` **0 FAIL / 0 WARN** (66 INFO = duplikat policy lama, pre-existing) · `audit:migrations` BERSIH. |

### Fase N — Hardening pasca-rilis: bersih-bersih MySQL, cron match basi, health, CI (2026-12-09)

| Langkah | Detail |
|---|---|
| Hapus kode MySQL mati | Dihapus: 21 file halaman legacy (`src/app/mysql`), 33 alias route (`src/app/api/mysql`), 14 service/lib legacy (`src/lib/mysql/*.ts`, `db.mjs`, `rbac-core.mjs`, `primary-route-map.ts`, shim `public-player-client.ts`), dependensi `mysql2`, serta 4 skrip mati (`scripts/mysql/db*.mjs`, `bootstrap-super-admin`, `result-workflow.integration`, `rbac.test`, `scripts/supabase/migrate-mysql-data`). **Dipertahankan** karena dipakai runtime: `competition-registration-core.mjs` (registrasi turnamen) dan `match-roster-core.mjs` (match-service). Branch MySQL mati di halaman pemain + entri `/mysql` di `protected-routes.mjs` ikut dibersihkan; test paritas/legacy diperbarui. |
| Cron penutup match basi | Migrasi `00086_expire_stale_matches.sql` (diterapkan live, tercatat `applied-2026-12-09`, drift BERSIH): RPC `expire_stale_matches(p_limit, p_grace_days=7)` service-role-only, menutup `open/full/in_progress/pending` yang lewat >7 hari dari jadwal (Asia/Makassar), melewati match dengan hasil `pending`/`confirmed` atau sengketa terbuka. `confirmed` = riwayat final (00048b melebur `completed`). Route baru `/api/cron/expire-stale-matches` (harian 02:30 UTC). Verifikasi live: 3 match basi ditutup, run kedua 0 (idempoten). |
| Health hardening | `/api/health` tidak lagi mengekspos status env, URL, kunci, atau pesan error; hanya status + konektivitas Supabase boolean; detail error ke log server. |
| CI | `.github/workflows/ci.yml`: trigger juga `release/**`; tambah `npm run test:unit` dan `npm run audit:migrations` (token via secret `SUPABASE_ACCESS_TOKEN`; bila secret belum ada, langkah memberi warning dan dilewati). Drift script kini menerima token dari env (fallback `.env.local`). |
| Gates | typecheck 0 · lint 0 · unit **592/592** · build sukses · `audit:migrations` BERSIH. |

### Fase O — Manajemen User (hapus akun) + hotfix signup (2026-12-09)

| Langkah | Detail |
|---|---|
| Fitur Manajemen User | Tab "Manajemen Pengguna & Pemain" → **Manajemen User** (settings + kartu dashboard). Super Admin mendapat aksi hapus akun (ikon tempat sampah, tersembunyi untuk diri sendiri & sesama Super Admin) dengan dialog konfirmasi ketik email. API `DELETE /api/admin/users/[id]` dijaga `requireApiRole("super_admin")`. |
| RPC `admin_delete_user` | Migrasi `00087` (+`00089` perbaikan audit, keduanya live & tercatat): hard delete FK-safe dalam satu transaksi. Guard: tidak bisa hapus diri sendiri, akun Super Admin, atau pengguna yang masih mengelola turnamen/komunitas. Menghapus percakapan buatan user, match yang diorganisasi + seluruh turunannya (`rating_history` eksplisit karena tanpa FK), mengalihkan `match_results.submitted_by` ke organizer match, SET NULL kolom RESTRICT/NO ACTION lain, lalu `public.users` + `auth.users`; audit `user.delete` dicatat. Route membersihkan objek storage (avatars/match-proofs/match-results/community-logos) dan menjalankan `mpr_recalculate_all_players()`. |
| Verifikasi E2E | Temp user: baris publik + auth terhapus, audit tercatat; host + match + participant + konversasi + rating_history terhapus; guard self/super_admin/turnamen/komunitas menolak dengan pesan Indonesia; transaksi rollback saat insert audit gagal (bug 00087 terdeteksi di uji, diperbaiki 00089). 2 user QA dihapus, 0 sisa. |
| **HOTFIX signup `00088`** | Pendaftaran akun baru GAGAL karena `player_profiles.self_assessed_level` bertipe enum `skill_level` sementara `handle_new_user()` memasukkan TEXT tanpa cast (`ERROR 42804`) — terdeteksi saat membuat user uji. Perbaikan: `starting_level::public.skill_level`. Bukti: admin create user 500→**200**, trigger mengisi users/player_ratings/player_profiles normal. |
| Gates | typecheck 0 · lint 0 · unit **597/597** · build sukses · `audit:migrations` BERSIH (00087–00089 tercatat). |

### Fase P — P0 follow-up produksi (2026-12-09, sesi lanjutan)

| Item | Detail |
|---|---|
| `public_players.total_exp` hilang di produksi | Terverifikasi live: `public.player_exp` / `match_exp_awards` ada dan berisi 4 baris (760 EXP), tetapi view `public_players` **tidak** memuat `total_exp` (migrasi 00073 tercatat, view-nya tidak pernah dibuat ulang). Akibatnya setiap pembacaan `/players`, `/leaderboard`, dan pencarian chat gagal sekali lalu mengulang tanpa kolom → dua round-trip + error tertulis per request. Perbaikan: `00090_fix_public_players_total_exp.sql` (applied, 201) membuat ulang view dengan `total_exp` di posisi terakhir; idempoten; grant `anon/authenticated/service_role` dipertahankan. Verifikasi: `information_schema` kolom ke-33 = `total_exp`; PostgREST anon `GET /rest/v1/public_players?select=user_id,display_name,total_exp` → **200** dengan nilai nyata (Ahmad Faisal 280, aabdiar 280, Bumi Tennis 160); tracking `schema_migrations` 94 baris, drift BERSIH. |
| Match basi | Sebelum: 7 `open` + 3 `expired`. Query aturan 00086 menemukan 2 `open` yang lewat >7 hari (TMP Court, 2 Des). `expire_stale_matches(200, 7)` dijalankan live (service_role): 2 match → `expired` dengan `metadata.status_reason='stale_expired'`; sisa stale = **0**; run kedua 0 (idempoten). Endpoint produksi `GET /api/cron/expire-stale-matches` dengan `CRON_SECRET` → **200** `{success:true,expired:0}`. Jadwal Vercel `30 2 * * *` sudah ada di `vercel.json`; konfirmasi log Vercel 02:30 UTC tetap dicek owner. |
| CI gate | Dijalankan lokal: typecheck 0 · lint 0 · unit **603/603** · build exit 0 · `audit:migrations` BERSIH (94 file / 94 tracked). Secret `SUPABASE_ACCESS_TOKEN` ditulis ke GitHub Actions repo `digiteks-ops/matchpoin` lewat API (sealed-box terenkripsi, HTTP 204; verifikasi secret ada, `updated_at=2026-12-09T10:16:28Z`) sehingga langkah "Migration drift" berjalan penuh, bukan skip. **Temuan saat verifikasi run CI:** workflow memang berjalan tetapi gagal di langkah Unit tests pada Node **22.23.5** — `node --test scripts/unit` tidak lagi memperluas direktori (dianggap modul) → `Cannot find module .../scripts/unit`; karena itu langkah drift/build ter-skip. Diperbaiki dengan runner portabel `scripts/run-unit-tests.mjs` (enumerasi `*.test.mjs` lalu `node --test <files>`), diuji di Node 20.12 **dan** 22.23.5: 603/603 lulus. `.env.example` mendokumentasikan variabel token (lokal: `.env.local`, CI: secret GitHub). |
| Artefak seeding — keputusan | 5 turnamen "Liga Tennis Season 1 Makassar" **dipertahankan**: menjadi turnamen perdana, peserta dipilih dari peringkat tertinggi setiap liga komunitas (3 `registration_open` dengan 3 peserta, 2 `cancelled`). 5 liga "MATCHPOIN League Q1 2027" (0 peserta, duplikat, tabel `leagues` legacy tidak dipakai aplikasi — `/tournament/daftar` memakai `tournaments`) **dihapus**; `league_participants` 0 baris. Backup: `backups/cleanup-2026-12-09T10-40-44-472Z/`. |
| Akun QA tersisa | Ditemukan 1 akun uji Fase O masih hidup dan tampil di direktori publik: `qa.delete.1796776361809@matchpoin.test` (dibuat 2026-12-09 00:32, 0 match/riwayat). Dihapus via RPC `admin_delete_user` (service_role, aktor Super Admin): `public.users` + `auth.users` = 0 baris; direktori publik kini 5 pemain nyata. |
| `rating_history` yatim — dipertahankan | 26 baris aktif (30 total) menunjuk match yang sudah dihapus: Ahmad Faisal 12, aabdiar 8, Bumi Tennis 6; total delta -253 / -620 / -377. **Seluruh** riwayat MPR ketiga pemain nyata berasal dari baris yatim ini (0 baris menunjuk match hidup). Membalik/menghapus semuanya lalu `mpr_recalculate_all_players()` akan menjatuhkan ketiganya ke rating awal 1000 dan mengosongkan leaderboard. Sesuai keputusan KEEP audit sebelumnya, baris dipertahankan; MPR tidak berubah (Bumi Tennis 3373 · matchpoin.id 2500 · Ahmad Faisal 2247 · aabdiar 1880 · lain 1000). Bila owner ingin riwayat bersih: balik 26 baris (`reversed_at=now()`, `reversal_reason`) + recalc — reversibel, tetapi mengubah MPR publik secara drastis. |

### Fase Q — CI drift merah: hash migrasi terikat line ending (2026-12-09, sesi lanjutan)

| Item | Detail |
|---|---|
| Gejala | Setelah `SUPABASE_ACCESS_TOKEN` aktif, langkah CI **Migration drift** gagal: `Hash tidak cocok : 50` lalu `DRIFT TERDETEKSI (50)`. Langkah Unit tests sudah hijau (fix Fase P berhasil); Build ter-skip. |
| Akar masalah | `content_hash` di `public.schema_migrations` di-backfill 2026-12-08 dari working tree Windows dengan `core.autocrlf=true`, sehingga 49 baris menyimpan SHA-256 isi **CRLF** dan 1 baris (`00082`) isi campuran (LF + baris akhir CRLF). Checkout CI di Linux memakai LF murni (git blob 94/94 LF, `* text=auto`), jadi setiap file tampak "berubah setelah diterapkan" padahal isinya identik. Bukan drift nyata. |
| Perbaikan | Logika hash diekstrak ke `scripts/supabase/migration-hash.mjs`: `canonicalHash()` (LF, untuk baris baru/backfill) dan `acceptedHashes()` (LF, CRLF, dan LF+baris-akhir-CRLF). `migration-drift.mjs` memakai `acceptedHashes()` saat membandingkan, sehingga perbedaan line ending tidak lagi dihitung sebagai drift, sedangkan perubahan isi sungguhan tetap terdeteksi. Tidak ada penulisan ke DB produksi. |
| Bukti | Sebelum: `Hash tidak cocok 50`. Sesudah: **0**, `BERSIH`, exit 0 — dijalankan pada checkout Windows (CRLF) **dan** pada salinan LF murni yang mensimulasikan CI. Uji negatif: menambah satu baris ke `00090` langsung memunculkan `MISMATCH` + exit 1 (deteksi drift asli tetap bekerja). Uji unit baru `scripts/unit/migration-hash.test.mjs` (4 kasus, termasuk hash `00082` yang tercatat). |
| Catatan | `00069_mpr_elo.sql` tetap `content_hash = NULL` dengan `source='migrated-from-migration_markers'` (warisan skema lama); skrip sengaja tidak menandai hash null sebagai drift. Bila ingin dilengkapi, jalankan `--backfill` (menyisipkan baris baru saja, bukan memperbarui hash lama). |
| Gates | typecheck 0 · lint 0 · unit **607/607** · build exit 0 · `audit:migrations` BERSIH (94/94). |

### Deferred (with rationale)

| Item | Why deferred |
|---|---|
| P2-3 rate limiting (S-6) | Bukan blocker launch; butuh desain (Upstash/Vercel WAF). Rekomendasi subagent audit kode: prioritaskan mutasi `/api/chat`, `/api/notifications`, pembuatan match. |
| P2-4 hydrateMatches / P2-5 dead enum states / P2-10 fallback rating | Verifikasi Fase J: `in_progress` hanya ditulis dead code mysql; `completed` hanya dibaca untuk baris legacy (00048b memigrasi `completed`→`confirmed`) — pertahankan di enum DB, boleh dicabut dari `VALID_STATUSES` setelah baris legacy habis. Bukan blocker. |
| P2-6 staging project, P2-7 verifikasi cron/email/WhatsApp produksi, P2-8 iOS Safari fisik | Butuh owner (provisioning project/staging, akses produksi, perangkat fisik). Fase J memverifikasi konfigurasi cron/webhook dari kode: `CRON_SECRET` wajib fail-closed di produksi (`src/lib/auth/cron.ts:14`) — owner tetap harus memastikan secret terpasang di Vercel. |
| Cap starting level mandiri ke 3500 (temuan Fase J) | Perubahan perilaku registration/onboarding — butuh keputusan owner dulu (lihat §13). |
| Penghapusan kode mysql mati (33 alias route + ~25 halaman + `src/lib/mysql` + deps `mysql2`) | **SELESAI Fase N** (2026-12-09). |
| CI: tambahkan `test:unit` + `audit:migrations` ke `.github/workflows/ci.yml` | **SELESAI Fase N** — tinggal menambahkan secret `SUPABASE_ACCESS_TOKEN` di GitHub agar langkah drift berjalan penuh. |



---

## 13. Keputusan & tindakan yang dibutuhkan dari owner (diperbarui pasca Fase K)

| # | Item | Status / tindakan | Prioritas |
|---|---|---|---|
| 1 | **Deploy produksi tertinggal** | **SELESAI (Fase K)** — push `release/audit-2026-12` (commit `0dd67f0`) + deploy Vercel `dpl_D8ZEQhHGX6tjP4viRr4yX3CLFwEA` READY. Verifikasi: header CSP ADA, `/tournaments/daftar` 307→`/tournament/daftar` 200, route `/host/matches` hidup, semua halaman kunci 200, format rating id-ID pada build baru. | ✅ Selesai |
| 2 | **Secret Vercel** | **TERVERIFIKASI Fase K**: `CRON_SECRET`, `GOWA_WEBHOOK_SECRET`, `GOWA_BASIC_AUTH`, `GOWA_ENABLED`, `GOWA_BASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` semua terpasang di environment Production. SMTP tidak diperlukan (forgot-password via `supabase.auth.resetPasswordForEmail`); `WHATSAPP_API_*` alternatif opsional; `GOOGLE_MAPS_API_KEY` opsional (fallback OSM). | ✅ Selesai |
| 3 | **Keputusan akun tes** | **DIEKSEKUSI Fase K** atas persetujuan owner: 8 akun tes dihapus (Ryan Achmad, E2E organizer, Rekemon, admin.komunitas1-5) beserta 60 match, 5 komunitas, percakapan, rating, dan objek storage terkait. **Fase P**: 5 turnamen "Season 1" **dipertahankan** sebagai turnamen perdana (peserta dari peringkat tertinggi tiap liga komunitas); 5 liga "Q1 2027" kosong dihapus; akun QA `qa.delete.*` dihapus. | ✅ Selesai |
| 4 | **Cap starting level mandiri** | Keputusan produk: batasi pilihan mandiri di `/api/profile/starting-level` + registration ke intermediate (3500); 3750/4000 hanya kalibrasi admin. (Kasus Rekemon sudah hilang bersama akunnya.) | 🟡 Keputusan produk |
| 5 | **Match lama tidak tertutup** | **TERTUTUP (Fase L)** — 4 match `confirmed` bertanggal lewat ternyata berjudul tes ("Tes", "Gas1", "Gas2", "asd") dan dihapus atas persetujuan owner; now **0** match confirmed lama. Sisa 12 match semua nyata. Cron penutup match tetap opsional. | ✅ Selesai |
| 6 | **WhatsApp GOWA http-400** | 3 pesan outbox gagal permanen (`http-400`, 3 attempts) milik pengguna nyata masih ada; 2 yang queued ikut terhapus bersama akun tes. Butuh akses dashboard GOWA untuk diagnosis (nomor tidak valid? kuota?). | 🟡 Sebelum launch bila notifikasi WA kritis |
| 7 | **Rate limiting (P2-3)** | Butuh provisioning (Upstash Redis atau Vercel WAF) + keputusan scope. Rekomendasi: mulai dari mutasi `/api/chat`, `/api/notifications`, pembuatan match/undangan. | 🟢 Bisa pasca-launch |
| 8 | **Staging project (P2-6) + iOS Safari fisik (P2-8)** | Provisioning project Supabase staging; uji perangkat fisik. | 🟢 Bisa pasca-launch |
| 9 | **CI** | **SELESAI Fase N + P + Q**: `test:unit` + `audit:migrations` sudah di workflow; secret `SUPABASE_ACCESS_TOKEN` ditulis ke repo GitHub (terverifikasi ada). Fase P memperbaiki runner unit di Node 22; Fase Q memperbaiki 50 "hash tidak cocok" yang ternyata murni perbedaan line ending (CRLF backfill vs checkout LF di CI) — bukan drift nyata. Gate lokal hijau (typecheck 0, lint 0, unit 607/607, build 0, drift BERSIH). Run CI berikutnya perlu dikonfirmasi hijau sampai langkah Build. | ✅ Selesai |
| 10 | **Cleanup kode mysql mati** | 33 alias route `api/mysql/*` + ~25 halaman redirect + `src/lib/mysql/*` + deps `mysql2` + ~10 script `test:mysql-*` terkonfirmasi mati. Jadwalkan penghapusan sebagai satu PR terpisah. | 🟢 Bisa pasca-launch |
| 11 | **`public_players.total_exp` hilang** | **SELESAI Fase P** — `00090` applied + tracked; pembacaan publik kembali satu round-trip (200 dengan `total_exp`), fallback tidak lagi terpakai. | ✅ Selesai |
| 12 | **Match lama masih `open`** | **SELESAI Fase P** — 2 match basi ditutup RPC 00086, sisa stale 0, endpoint cron produksi 200. Owner tinggal memastikan log Vercel 02:30 UTC besok. | ✅ Selesai (log cron: cek owner) |
| 13 | **26 `rating_history` yatim** | **DIPERTAHANKAN (KEEP) + catatan Fase P** — seluruh MPR 3 pemain nyata berasal dari baris ini; membaliknya menjatuhkan mereka ke 1000. Perlu keputusan owner bila ingin riwayat bersih (recalc akan mengubah MPR publik). | 🟡 Keputusan owner |

**Verifikasi yang sudah dilakukan agen (tanpa owner):** seluruh gate DB hijau (94 migrasi tracked, drift=0, policy drift=0, RLS 0 FAIL/0 WARN), 00084 applied + terverifikasi (anon `/admin_users` 500→200), 00090 applied (view `public_players.total_exp` kembali), search_path 0 unpinned, storage anon-upload ditolak, hard-delete akun tes Fase K/P (0 orphan, direktori publik 5 pemain nyata), stale match 0, typecheck 0, lint 0, unit 603/603, build exit 0.

---

## Appendix A — Verification queries used

All read-only, run against `flbiltsyobllkxydyufq` via the Supabase Management API.

```sql
-- RLS coverage (expect 0 rows)
SELECT n.nspname||'.'||c.relname AS tbl
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','storage') AND c.relkind IN ('r','p')
  AND NOT c.relrowsecurity;

-- SECURITY DEFINER search_path pinning via proconfig (authoritative)
SELECT p.proname, array_to_string(p.proconfig,' | ') AS proconfig
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prosecdef AND p.proname NOT LIKE 'pg_%';

-- Anonymous EXECUTE on rating RPCs
SELECT p.proname, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec
FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
  AND p.proname IN ('mpr_set_player_rating','apply_match_rating_change',
                    'apply_match_rating_changes','award_match_exp');

-- Migration drift probes
SELECT (SELECT count(*) FROM pg_proc WHERE proname='mpr_v3_to_v4'
          AND pronamespace='public'::regnamespace)                    AS fn_v4,
       (SELECT count(*) FROM pg_constraint
          WHERE conname='chk_player_ratings_current_v4')               AS chk_v4,
       (SELECT column_default FROM information_schema.columns
          WHERE table_name='player_ratings'
            AND column_name='current_rating')                          AS default_rating;

-- Migration 00069 markers: mpr_v3_to_v4 → 0 (absent), chk_*_v4 → 0 (absent),
-- current_rating default → '3000' (should be 1000). All three confirm 00069 unapplied.
```

## Appendix B — Local artifacts

| File | Purpose |
|---|---|
| `backups/phaseB-2026-12-07T22-09-51-257Z/` | Phase B restore point (7 tables + schema snapshot; gitignored) |
| `scripts/supabase/backup-phaseB.mjs` | Management-API backup script; reuse for the T1/T2 cleanup |
| `%TEMP%\opencode\mp-db.mjs` | read-only PostgREST helper |
| `%TEMP%\opencode\mp-sql.mjs` | Management API SQL runner |
| `%TEMP%\opencode\dump-*.json` | local DB snapshots (users, profiles, ratings, matches, participants, results) |
| `%TEMP%\opencode\mobile-audit.mjs` | Playwright 375px audit |
| `%TEMP%\opencode\s12..s21-*.mjs` | analysis scripts referenced in this report |
