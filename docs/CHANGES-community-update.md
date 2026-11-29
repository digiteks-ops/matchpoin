# MATCHPOIN Community Update — Change Log & Release Notes

Public domain: https://matchpoin.web.id · Instagram: @joinmatchpoin · Threads: @joinmatchpoin

## Summary by phase

### Phase 1–2 — Roles, communities, first host flows
- Added HOST role, host approval, RBAC, communities, community members, disputes, audit logs.
- Split the Liga page from the community page; community pages show logo and player list.
- Players can request to join many communities; hosts accept/reject requests.
- Removed "Cari Pemain" from the main navbar (it remains on `/leaderboard` and the footer).

### Phase 3 — Community membership and logos
- Join/leave/re-apply flow with host approval and in-app/WhatsApp notifications.
- Approved hosts upload community logos (2 MB max, magic-byte validation, 512×512, WebP).
- Logos appear on community lists/details, match cards, and the community leaderboard.

### Phase 4 — Player-created matches, disputes, rating integrity
- Players can create open matches or challenge another player (target rating ±100).
- Match results require a photo proof in the private `match-proofs` bucket; EXIF/GPS stripped.
- Result flow: submit → opponent confirm or dispute → host/admin resolution → 24h auto-confirm.
- MPR is applied once per confirmed match; admin void/change-winner reverses and recalculates.
- Challenge expires when its scheduled start time passes without acceptance.
- Anti-farming: same pair limited to 2 challenges per 7 days; max 5 active challenges.

### Phase 5 — Referral, ranking, and public pages
- Host referral links with QR download; signup referral attribution.
- Community ranking by member wins, pagination (21/page) on `/players` and `/leaderboard`.
- Leaderboard shows rating beside the name and only W/L in the record column.
- Removed old "MPR xxxx · xW yL" record wording and rating text beside names in `/players`.

### Phase 5A/5B — Domain, socials, GOWA WhatsApp
- Central config `src/lib/site-config.ts`: `https://matchpoin.web.id`, Instagram, Threads.
- Canonical/OG/sitemap/robots/referral/QR/WhatsApp links use the central domain.
- WhatsApp gateway moved to GOWA with a database outbox, retries, webhook opt-out (BERHENTI/STOP).
- Match creators invite players by target rating via WhatsApp; invitations are also visible in-app.

### Phase 6B — QA and photo privacy hardening
- Host-recorded matches now also upload to the private proof bucket, validate magic bytes, and strip EXIF/GPS.
- Result submission verifies that proof object keys really exist in storage (direct API bypass with fake paths is rejected).
- Legacy public photo URLs remain readable for old rows; no new result photo is uploaded to the public bucket.

## Database migrations (community update)

Apply in order in the Supabase SQL Editor. All are additive/idempotent; none drops or renames production data.

| Migration | Purpose |
| --- | --- |
| `00047_phase1_roles_rbac_communities.sql` | HOST role, RBAC helpers, communities/members, disputes, audit tables, match workflow columns |
| `00048a_phase4_status_values.sql` | New match/result status enum values (separate commit for enum safety) |
| `00048b_phase4_dispute_auto_confirm_audit.sql` | Dispute/confirm/resolve/auto-confirm RPCs, audit triggers |
| `00049_phase5_referral_and_community_ranking.sql` | Referral codes, community_referrals, signup referral trigger |
| `00050_rename_league_season1_makassar.sql` | Rename league/tournaments to Liga Tennis Season 1 Makassar |
| `00051_retire_legacy_decimal_rating.sql` | Retire legacy decimal rating; MPR only |
| `00052_mexicano_source_idempotency.sql` | Unique source_id for Mexicano submissions |
| `00053_registration_whatsapp_and_referrer.sql` | Store WhatsApp number and explicit referrer on signup |
| `00054_host_approval_and_registration_cleanup.sql` | Host applications pending Super Admin approval |
| `00055_ranked_matches.sql` | `is_ranked` compatibility columns (flag retained; later phases count every confirmed match) |
| `00056_community_join_requests.sql` | Membership status, description, join-request notifications |
| `00057_community_logo.sql` | Logo columns, public `community-logos` bucket and host-only write policies |
| `00058_phase4_expired_status.sql` | `expired` status enum |
| `00059_phase4_player_matches.sql` | Rating-range joins, stale-challenge expiry, indexes |
| `00060_phase4_player_matches_rls.sql` | Players can create matches; private `match-proofs` bucket and policies |
| `00061_phase4_admin_review.sql` | Rating reversal columns, atomic rating batch, admin resolve RPC |
| `00062_phase5b_whatsapp_gowa.sql` | GOWA outbox, match invitations, opt-out, atomic claim RPC |

## Environment variables (names only)

Local values live in `.env.local` / `.env`; production values live in Vercel → Project → Settings → Environment Variables (Production).

**Supabase (public + server)**
- `NEXT_PUBLIC_SUPABASE_URL` — local, Vercel
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — local, Vercel
- `SUPABASE_SERVICE_ROLE_KEY` — local, Vercel (server only, never `NEXT_PUBLIC_`)
- `SUPABASE_DB_URL` — local only (backup/migration scripts)
- `SUPABASE_STORAGE_AVATARS_BUCKET` — optional override
- `SUPABASE_STORAGE_EVIDENCE_BUCKET` — optional override
- `SUPABASE_STORAGE_PROOF_BUCKET` — optional override (default `match-proofs`)
- `SUPABASE_STORAGE_TOURNAMENT_BUCKET` — optional override
- `NEXT_PUBLIC_SUPABASE_STORAGE_RESULTS_BUCKET` — legacy public bucket name; no new uploads

**App and social**
- `NEXT_PUBLIC_SITE_URL` — local, Vercel (`https://matchpoin.web.id`)
- `NEXT_PUBLIC_APP_URL` — legacy, local scripts
- `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_DEFAULT_TIMEZONE`
- `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_ADMIN_WHATSAPP_NUMBER`
- `CRON_SECRET` — local, Vercel (required by cron endpoints)
- `AUTH_SECRET` — local

**GOWA WhatsApp gateway (server only)**
- `GOWA_ENABLED` — local, Vercel (`false` for first deploy, then `true`)
- `GOWA_BASE_URL` — local, Vercel
- `GOWA_BASIC_AUTH` — local, Vercel
- `GOWA_DEVICE_ID` — optional
- `GOWA_WEBHOOK_SECRET` — local, Vercel (required in production)
- Legacy optional: `WHATSAPP_API_URL`, `WHATSAPP_API_TOKEN`, `WHATSAPP_API_STYLE`

**Optional / one-time**
- `DATABASE_URL` (legacy MySQL rollback), `SESSION_*`/SMTP vars, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `MATCHPOIN_BOOTSTRAP_SECRET`, `MATCHPOIN_BACKUP_DIR`, `R2_*`

## Run and test locally

```bash
npm install
npm run dev                 # Next.js on http://localhost:3000
npm run typecheck
npm run lint
npm run build
npm run test:unit
npm run test:rating
npm run test:supabase-storage
```

Apply local migrations with your existing Supabase SQL Editor flow, then verify read-only with `supabase/verify/phase4.sql`.

## GOWA operating notes

- Link the WhatsApp number by opening the GOWA instance dashboard, scanning the QR from WhatsApp → Linked Devices, and confirming `GET /app/status` reports connected/logged in.
- Keep `GOWA_ENABLED=false` until the number is linked and "Kirim pesan tes" succeeds from `/admin/whatsapp`.
- The app queues messages in `whatsapp_outbox`; Vercel Cron processes small batches with retries and random delays.
- On the Vercel Hobby plan cron jobs may run only once per day, so `vercel.json` schedules each job daily. Upgrade to Pro (or use an external scheduler) if hourly/10-minute processing is required. In-app reads also trigger auto-confirm and challenge expiry.
- Ban risk: unofficial WhatsApp Web gateways can be rate-limited or banned. Send only transactional messages, keep volume low, and never bulk-blast.
- Opt-out: inbound `BERHENTI` / `STOP` is written by the webhook to the opt-out table and blocks future sends. The webhook requires `GOWA_WEBHOOK_SECRET` in production.
- If the gateway is down, the app keeps working; messages stay queued or are skipped when `GOWA_ENABLED=false`.

## Suggested follow-ups

- Migrate to the official WhatsApp Business API for higher deliverability and lower ban risk.
- Add a co-host role for communities.
- Add community statistics (active players, matches per month, win rate).
- Add invite-to-community via QR.
- Add an admin chat button with a configurable phone number.
- Migrate legacy `match-results` public objects into `match-proofs`, then make the old bucket private.

## Rollback plan

1. Vercel → Deployments → previous Ready deployment → **Instant Rollback**.
2. Migrations are additive; no database rollback is required for a code rollback.
3. If data is corrupted, restore the pre-release Supabase backup/snapshot and re-deploy the matching code tag.
4. If GOWA causes issues, set `GOWA_ENABLED=false` in Vercel and redeploy; the app falls back to wa.me links.