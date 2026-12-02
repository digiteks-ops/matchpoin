# MATCHPOIN — UI Redesign Prompt (paste-ready)

> **Where to paste:** a repo-aware coding agent (Claude Code, Cursor, Codex, Kilo).
> Do **not** paste this into v0 / Lovable / Figma AI — those tools cannot see the
> repo, so the result will not match the backend.
>
> **Before pasting, confirm these five inputs:**
>
> 1. Agent has write access to this repository (not a blank sandbox).
> 2. Work on a branch: `redesign/court-scoreboard` from `main`.
> 3. Brand colors stay `#0B1F44` (navy) and `#A6FF00` (tennis green). If they
>    changed, replace the three hex values in the prompt and in
>    `tailwind.config.ts`.
> 4. The PWA entry point may be added to `/profile` (yes/no).
> 5. Nothing else is required: no env vars, no database access, no new accounts.
>
> **Visual reference:** `docs/design/layout-board.html` (rendered PNGs in
> `docs/design/preview/`). Open it before starting.

---

You are a senior product designer and frontend engineer. You are working inside
the existing **MATCHPOIN** repository: Next.js App Router + TypeScript + Tailwind
CSS + Supabase, live at https://matchpoin.web.id. The app already works. Your
job is a **visual and layout redesign only**: give it a distinctive tennis
identity and fix the mobile layout. Do not rebuild the app.

## 1. HARD RULES — DO NOT DESYNC THE BACKEND

1. Presentation layer only. You may edit JSX, `className`, layout wrappers,
   spacing, color, type, borders, shadows, responsive breakpoints, CSS tokens,
   and presentational components in `src/components/ui/*`.
2. Never change data flow. Do not touch:
   - `src/app/api/**`, `src/lib/**` (services, supabase, rating, notifications,
     chat, pwa core), `supabase/**`, `mysql/**`, `scripts/**`, `middleware.ts`
   - `src/app/auth/**`, `.env*`, `package.json` dependencies
3. Never change: file names, route paths, exported component names, prop shapes,
   `href` values, query params, form field names, `data-*` attributes, or test
   selectors.
4. Do not add or remove dependencies. Stack stays Next.js App Router, Tailwind,
   Radix, `lucide-react`, `class-variance-authority`. Extra fonts only through
   `next/font/google`.
5. All user-facing copy stays **Bahasa Indonesia**. Code, comments, and commit
   messages stay English. Do not invent new copy; restyle the existing one.
6. If a visual fix would require changing logic to look right, STOP and leave it
   as-is. A plain screen that works beats a pretty screen that breaks. Never
   comment out logic to make something fit.
7. Do not commit unless explicitly asked.

## 2. VERIFIED FACTS (do not re-invent)

- Brand: MATCHPOIN, tagline "Track Your Rating and Improve", launch region
  Makassar.
- Rating MPR, scale 0–4.999, five tiers: Novice 0–1.999, Beginner 2.000–2.999,
  Intermediate 3.000–3.499, Upper Intermediate 3.500–3.999, Advanced 4.000–4.999.
- Roles: PLAYER, HOST, ADMIN.
- Routes that exist — keep them, do not add menu entries for redirects:
  `/` `/matches` `/matches/[id]` `/matches/new` `/matches/mine` `/leaderboard`
  `/communities` `/communities/[id]` `/tournament` `/tournament/daftar`
  `/players` `/players/[id]` `/player` `/profile` `/profile/edit`
  `/profile/history` `/chat` `/chat/[conversationId]` `/notifications`
  `/host/**` `/admin/**` `/login` `/register` `/jadi-host` `/privacy` `/terms`.
  `/tournaments` redirects to `/tournament`; `/league` redirects to
  `/tournament/daftar`. They must stay redirects, not menu items.
- Global components rendered from `src/app/layout.tsx` on every page: `Navbar`,
  `Footer`, `WhatsappFloat`, `FloatingChatLoader`, `InstallPromptLoader`.
- PWA is already wired: `public/manifest.webmanifest` (`display: standalone`,
  `start_url: /`, 192/512 + maskable icons, two shortcuts), `public/sw.js`,
  `src/lib/pwa/install-prompt-core.mjs`, and `INSTALL_BOOTSTRAP_SCRIPT` inline in
  the root layout.
- Install rules live in `install-prompt-core.mjs` and must not change: Android
  uses `beforeinstallprompt`; iOS uses the "Bagikan → Tambah ke Layar Utama"
  guide; hide when already standalone or dismissed for 14 days.
- Font: Plus Jakarta Sans via `next/font/google` (`--font-sans`). Keep it.
- Verification commands: `npm run lint`, `npm run typecheck`, `npm run build`,
  `npm run test:e2e:playwright`.

## 3. DESIGN DIRECTION — "COURT SCOREBOARD"

Identity comes from a tennis scoreboard, not from a SaaS template.

- Light surfaces like court paper. Navy panels only for score blocks and key
  information, never for whole pages.
- Structure comes from hairlines, not shadows. Shadows only for floating
  elements: FAB, sheet, dropdown.
- Tennis green `#A6FF00` is a **signal**, never decoration. Use it only for the
  primary CTA, "Terbuka"/"Live" status, the active tab baseline, and the rating
  range ribbon. Never as a large background.
- Numbers are the hero: MPR, score, date, time, slot count. Use condensed
  numerals with `font-variant-numeric: tabular-nums`.

Tokens (add to `globals.css` / `tailwind.config.ts`; keep existing
`matchpoin-navy` and `matchpoin-tennis`):

```
court   #EFF2ED   page background (green-biased neutral)
paper   #FFFFFF   cards, navbar, tab bar, sheets
ink     #0B1F44   navy brand, primary text, score panels
ink-2   #133177   navy gradient end
ball    #A6FF00   tennis green signal
line    rgba(11,31,68,.12)   every divider
win     #0E7C4A   match result / success
warn    #B45309
danger  #B42318
```

Typography: body Plus Jakarta Sans; numbers and small labels Barlow Condensed
600/700 via `next/font/google`, uppercase with `letter-spacing: .04em` for
eyebrows, `tabular-nums` everywhere a number can line up.
Scale: 12 / 14 / 16 / 20 / 28 / 36 / 48. Radius: cards 12px, controls 8px,
chips/pills 999px. Reduce excessive `rounded-2xl`.

## 4. NAVIGATION

Desktop (>= 768px):

- Sticky header, 64px, paper background with a hairline bottom border.
- Left: logo (links to `/`), then Pertandingan · Turnamen · Liga Komunitas ·
  Leaderboard.
- Active item: 2px tennis-green baseline, not a grey pill.
- Right: notification bell, avatar menu (Dasbor, Profil, Keluar).
- Guest: "Masuk" (ghost) + "Daftar Gratis" (green).
- There is **no "Beranda" item in the navbar**. The logo is home. "Beranda"
  may stay in the footer only.
- Remove the hamburger and mobile drawer entirely.

Mobile (< 768px):

- Header 56px: logo on the left; bell + avatar on the right. Guest header must
  still render a visible link named "Masuk" (an E2E test asserts it inside
  `role="banner"`).
- Add a bottom tab bar: `src/components/layout/mobile-tab-bar.tsx`.
  Five items: Laga `/matches` · Turnamen `/tournament` · Liga `/communities` ·
  Peringkat `/leaderboard` · Profil `/player`.
  Icon 22px + label 10px. Active: navy icon + 2px tennis-green baseline.
  Height 56px + `env(safe-area-inset-bottom)`.
  Guest tapping Profil goes to `/login`.
- Active state must also match nested routes (`pathname.startsWith`), so
  `/matches/[id]` keeps "Laga" active.
- Add bottom padding to `<main>`:
  `calc(56px + env(safe-area-inset-bottom) + 16px)` so content is never hidden
  behind the tab bar.

## 5. MOBILE LAYOUT

- Test at 360px. Every card: `min-w-0`, titles `truncate` or `line-clamp-2`.
  No horizontal page scroll.
- Leaderboard table wrapped in `overflow-x-auto`; the body must not scroll
  sideways.
- Primary page action (e.g. "Buat Pertandingan") becomes a sticky action bar
  directly above the tab bar, not a button buried in the list.
- Respect `env(safe-area-inset-top/bottom)` on header, tab bar, and action bars.
- Tap targets at least 44px.

## 6. FLOATING CONTROLS (current mobile pain point)

Today three fixed elements share the same corner: WhatsApp (bottom-right),
Chat (bottom-right, above WhatsApp), Install PWA (bottom-left). At 360px they
cover cards and the tab bar.

New rules:

1. Desktop: keep the vertical stack bottom-right — Chat FAB (navy, 56px) above
   WhatsApp FAB (emerald, 56px), 12px gap, 24px offset. Install prompt is a
   small bottom-left pill, at most once per session.
2. Mobile: same two FABs, right 16px, stacked with a 12px gap. Place the stack
   above the bottom chrome that is present on the page: tab bar (56px) → install
   banner (56px) → sticky page action (56px), plus a 12px gap. Chat is primary
   (navy, 56px) at the bottom of the stack; WhatsApp is secondary (emerald,
   44–48px) above it. This is 3 floating elements → 2, with no overlap.
   - Keep the accessible name `Buka chat` on the chat launcher; it opens the
     existing dialog named `Chat` (E2E depends on both).
   - Keep `Chat Admin lewat WhatsApp` on the WhatsApp link.
   - Guests must not see the chat launcher (E2E asserts it is absent).
   - Do not change `z-index` so the chat panel stays above page content but
     below modals.
3. Install PWA on mobile: do **not** use a floating pill. Use a 56px banner
   pinned directly above the bottom tab bar, full width, with "Pasang" and a
   close button. If a sticky page action also exists, stack them:
   tab bar → install banner → page action, 8px apart, never overlapping.
4. Add a permanent "Pasang Aplikasi" entry on `/profile` so users who dismissed
   the banner can still install.
5. Every FAB needs `aria-label`, `focus-visible` ring, and must never cover a
   form submit button.

## 7. PWA INSTALL (already implemented — restyle only)

- Do not edit `src/lib/pwa/install-prompt-core.mjs`, `public/manifest.webmanifest`,
  `public/sw.js`, or `INSTALL_BOOTSTRAP_SCRIPT`.
- Only change the presentation in `src/components/pwa/install-prompt.tsx`:
  - Android: call the already-captured `beforeinstallprompt` event.
  - iOS: show the "Bagikan → Tambah ke Layar Utama" guide.
  - Hide when standalone or dismissed (14 days).
- Keep the install entry reachable on Android and iOS. Do not add a new install
  library.

## 8. FILES BY PHASE

Phase 1 — Foundation
`src/app/globals.css`, `tailwind.config.ts` (tokens + type only),
`src/components/ui/{button,card,badge,input,empty-state,tabs}.tsx`

Phase 2 — Navigation
`src/components/layout/navbar.tsx` (remove hamburger/drawer),
`src/components/layout/mobile-tab-bar.tsx` (new),
`src/app/layout.tsx` (mount tab bar + main padding)

Phase 3 — Floating + install
`src/components/layout/whatsapp-float.tsx`,
`src/components/chat/floating-chat-widget.tsx` (position wrapper only),
`src/components/pwa/install-prompt.tsx` (presentation only),
`src/components/layout/fab-dock.tsx` (new, optional)

Phase 4 — Landing
`src/app/page.tsx` (hero, how it works, MPR ladder, match card, CTA)

Phase 5 — Pages
`src/app/matches/**`, `src/app/leaderboard/**`, `src/app/communities/**`,
`src/app/tournament/**`, `src/app/(protected)/player/page.tsx`,
`src/app/(protected)/profile/page.tsx`, `src/app/(auth)/login/page.tsx`,
`src/app/(auth)/register/page.tsx`

Phase 6 — QA
Fix regressions, run all verification commands.

## 9. DEFINITION OF DONE

- `npm run lint`, `npm run typecheck`, `npm run build` pass.
- `npm run test:e2e:playwright` passes; no test selector or button label changed.
- At 360px: no horizontal scroll, no clipped card, no button hidden behind a
  FAB, tab bar, or install banner.
- Mobile header has no hamburger. No "Beranda" item in the navbar. Logo always
  links to `/`.
- All data currently shown is still shown. No new fetch, field, endpoint, or
  database call.
- Only two floating controls remain on mobile, plus the install banner.
- Every touched page uses the same card, button, spacing, and type scale.

## 10. OUTPUT FORMAT

After each phase, report at most 5 lines: what changed, which files, and the
result of `npm run lint && npm run typecheck && npm run build`. At the end, list
every changed file and confirm the verification commands. Do not commit.
