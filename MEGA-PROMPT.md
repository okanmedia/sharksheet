# MEGA PROMPT — Sharksheet (sharksheet.io): brand + calculators + pick ledger + bet tracker + money rain + team logos

> Everything this prompt references is already in this project folder: the logo system, money rain files, and all 124 team logos. Nothing to download or move first.

---

## 0. Who you're building for

Sharksheet is a sports betting picks and odds brand for the average recreational sports bettor in the US and Canada (21+). Not sharps, not a meme page. Think: the guy who bets parlays and player props on the big games with his friends and wants a bigger payout. Everything must be usable on a phone in under 10 seconds. Most traffic comes from TikTok, Instagram, and X.

The site later grows into an odds aggregator and a paid tier. This build covers the free products:
1. Brand system
2. Calculator suite (SEO + utility, no login)
3. Public pick ledger (every Sharksheet pick, timestamped before the game, auto-graded, undeletable)
4. Bet tracker (users log their own bets)
5. Money rain celebration (files already provided)
6. Team logos (static files)

Domain: https://sharksheet.io (use it for canonical URLs, Open Graph tags, the sitemap, and robots.txt). Social handles: @sharksheet on Instagram and TikTok; X handle to be confirmed (leave it as a config value).

## 1. How to work

- Build in the phases below. **Stop after each phase**, show me what was built, how to test it locally and on Netlify, and any steps I must do by hand (accounts, env vars, SQL). Wait for me to say "continue".
- Plan first: before Phase 1, show me the full file structure and a one-line summary of each phase.
- Code must be commented and readable; I maintain it myself.
- Ask before adding any dependency not listed here.
- I develop on a Chromebook: keep tooling minimal and give exact commands.

## 2. Stack (hard requirements)

- Vanilla HTML, CSS, and JS. No React/Vue/Next, no build step. GSAP allowed for subtle motion.
- Hosting: Netlify (static site + Netlify Functions + Scheduled Functions).
- Database and auth: Supabase (Postgres, Row Level Security, email magic-link auth). supabase-js from a CDN on the frontend.
- Charts: Chart.js from a CDN.
- Secrets live only in Netlify environment variables and are used only inside Functions. Never in frontend code. Env vars: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (public, frontend ok), `SUPABASE_SERVICE_KEY`, `ODDS_API_KEY`.

Files already in the project (do not regenerate or rewrite):
- `/js/money-rain.js` — finished, tested overlay module, exposes `MoneyRain.play()`.
- `/media/money-rain.mp4` (desktop) and `/media/money-rain-mobile.mp4` (mobile).
- `/media/team-logos/{league}/{abbr}-{size}.webp` — all 124 NFL, NBA, MLB, NHL team logos (sizes 128 and 64). `/media/team-logos/README.md` lists every abbreviation.
- `/brand/logo/` — the complete Sharksheet logo system (4 logo levels, wordmark, lockups, social banner, link preview, profile picture, story cover, merch mockups), each as SVG + PNG. `/brand/logo/README.md` explains every file.

---

## 3. Brand system — "Monte Carlo"

Old-school European casino: deep emerald felt, ivory cards, polished brass. Green means money. Classy and confident, simple enough to read in half a second.

### Colours (exact hex)
- Emerald (page background): `#0B3B2C`
- Emerald raised (cards, panels): `#134A38`
- Emerald high (hover, dividers): `#1C5A45`
- Ivory (primary text): `#F6F0E1`
- Ivory muted (secondary text): `#9DB5A8`
- Brass (the only accent: logo, badges, highlights, primary buttons): `#B8893B`
- Brass light (hover): `#D2A65A`
- Ink black (depth/shadows only): `#111111`

Results colours, used ONLY for win/loss/push indicators, record stats, and profit figures:
- Win `#4CC27E` · Loss `#C8414B` · Push/void `#9DB5A8`

Rules: emerald + ivory + brass do 95% of the work. Brass never means win. All text meets WCAG AA. Light variant (emails, print): ivory background, emerald text, brass accents.

### Type (Google Fonts)
- Display, logo, headlines: Playfair Display 500–700. Headlines in sentence case; wordmark "Sharksheet" in title case.
- Labels, taglines, small caps headings ("SHARP PICKS · BEST PAYOUTS", button labels if all caps): Oswald 600, uppercase, letter-spaced. This matches the logo system.
- Body/UI: Inter 400/500.
- All numbers (odds, payouts, records, units): JetBrains Mono, or Inter with tabular numerals. Payout numbers are the hero of every pick card.

### Logo and badges
- Logo: the full Sharksheet logo system is already in `/brand/logo/`. Use these exact files everywhere; do not redraw, recolour, or restyle them. Read `/brand/logo/README.md` for which level goes where:
  - `2-primary/` (chip + shark): site header (as the horizontal lockup in `6-lockups/`), app icon, social share image, PWA icons.
  - `4-monogram/` (chip with the shark-shaped "S"): favicon set (16, 32) and anything under 32px. Use `2-primary` for 180 apple-touch, 192 and 512 icons.
  - `3-shark/`: small decorative uses, the loading spinner, empty states.
  - `1-badge/`: footer, about page, and the 'PAID' win celebration.
  - `7-applications/link-preview-1200x630.png`: default Open Graph / Twitter card image.
  - `5-wordmark/`: text-only spots. Never re-typeset "Sharksheet" in a font; use the wordmark file.
  Use `-dark` files on emerald, `-light` files on ivory, `-transparent` files over anything else. The shark is always ivory in every version. Generate the web manifest from these files.
- Signature details: the gold $ eye and the card suits on the chip. Keep them visible; never crop the logo so the eye is lost.
- Content-type badges as casino chips: circular, brass notched rim, emerald centre, ivory icon, label on rim. Same geometry for all:
  - Parlay of the week (stacked chips) · Sharp bet (crosshair) · Player prop (jersey) · Arb (two-way arrows) · Straight pick (single card)

### Motifs
- Pick cards styled like premium playing cards: thin brass inner border, rounded corners, suit-style corner marks.
- Thin brass hairlines and small art-deco corner ornaments as dividers, used sparingly.
- Optional very subtle felt texture on large emerald areas only, never behind small text.
- Winning picks: brass "PAID" stamp. Losing picks: muted "BUST" stamp. Same layout either way.
- Flat and clean: no glows, no heavy gradients, no 3D.

### Voice
Confident, smooth, a bit of swagger, like a sharp-dressed dealer. Short sentences, plain language: "best payout", "where to get the best price", not "+EV" or "line shopping". Light humour. Never promise wins or call a pick guaranteed.

### Compliance footer (every page)
"For entertainment and informational purposes only. Sharksheet does not accept bets. 21+ in most US states (19+ in most of Canada). Gambling problem? Call 1-800-GAMBLER (US) or your provincial helpline." Link to a `/responsible-gambling` page. No sportsbook affiliate links yet; leave a clearly marked placeholder component.

---

## PHASE 1 — Brand foundation + calculator suite (no backend)

### 1a. Brand foundation
- `/css/tokens.css`: CSS custom properties for every colour, font, radius, spacing, and shadow above.
- `/css/base.css`: reset, typography scale, buttons, inputs, cards, tables, badges, footer.
- Logo files are already in `/brand/logo/` (do not regenerate). Chip badge SVGs go in `/brand/badges/`.
- `/brand-guide.html`: one page showing palette, type scale, logo usage, badges, a sample pick card (win + loss stamp versions), and do/don't examples.
- **Stop here first and show me the sample pick card for approval before continuing Phase 1.**

### 1b. Shared odds maths — `/js/odds.js`
Pure functions, used by every product:
- American ↔ decimal ↔ fractional ↔ implied probability
- payout and profit from stake + odds
- parlay combined odds and payout (any number of legs)
- no-vig fair odds (2-way and 3-way markets)
- hold/vig %
- units won/lost, ROI %, win rate (pushes excluded from win rate, included in record)

`/tests.html` runs browser assertions with pass/fail output. Cover +100/-100, -1000 favourites, pushes, voids, one-leg parlays, bad input.

### 1c. Calculators under `/tools/` (each its own URL)
- Odds converter
- Parlay calculator (add/remove legs, combined odds + payout)
- No-vig / fair odds
- Hold (vig)
- Hedge (original bet + hedge odds → stake for guaranteed profit or break-even)
- Kelly (full/half/quarter; warn when edge ≤ 0)
- Arbitrage (2-way and 3-way stakes, guaranteed profit %, flag when no arb)

Each page: live results as you type, clear validation errors, "Copy result" button, a short plain-English "how this works" section (SEO), unique title + meta description, Open Graph tags, compliance footer. `/tools/` index links to all.

**Money rain hook (parlay calculator only):** load `/js/money-rain.js` with `defer` and call `MoneyRain.play()` when the user presses Calculate (or the result settles after typing, debounced 800 ms) AND the parlay has 3+ legs AND the payout is +300 or longer.

---

## PHASE 2 — Supabase schema

Give me one `schema.sql` to paste into the Supabase SQL editor, plus a `seed-teams.sql` with all 124 teams, and step-by-step setup instructions (project, auth settings).

`profiles`: id (auth user), display_name, is_admin, unit_size, currency (USD/CAD), created_at.

`picks` (the Sharksheet ledger): id, created_at (server default now()), sport, league, event_name, home_team_id, away_team_id, event_start (timestamptz), market (moneyline/spread/total/prop/parlay), selection, odds_american, units, content_type (enum of the 5 badges), book (where the best price was), note, status (pending/win/loss/push/void), graded_at, external_event_id, result_detail, grade_override_reason.
- `parlay_legs` linked to picks; each leg has its own selection, odds, and status.
- Integrity enforced in the database, not just the UI:
  - Insert rejected if created_at ≥ event_start.
  - After insert, only status, graded_at, result_detail, grade_override_reason can change; a trigger blocks every other edit and blocks DELETE entirely.
  - Writes: admins only. Reads: public.
- Stats (record, units, ROI, win rate by sport/content type/date range) computed in a Postgres view or function so numbers are identical everywhere.

`bets` (user tracker): id, user_id, created_at, placed_at, sport, event_name, market, selection, odds_american, stake, book, status, cashout_amount, settled_at, tags, notes, source_pick_id (nullable). RLS: users only see/edit their own rows.

`teams`: id, league (nfl/nba/mlb/nhl), name, short_name, abbreviation (must match the logo file names in `/media/team-logos/README.md`), primary_color, secondary_color, provider_team_id (nullable), updated_at. Include a seed file that inserts all 124 teams with names, abbreviations, and official primary/secondary colours.
`team_aliases`: alias text, team_id (for matching provider name differences like "LA Clippers" vs "Los Angeles Clippers").

---

## PHASE 3 — Public pick ledger

- `/record`: headline stats (W-L-P, units, ROI, win rate), filters (sport, content type, 7d / 30d / season / all time), full chronological table: chip badge, teams with logos, odds, units, result, posted timestamp. Charts: cumulative units over time (line), ROI by content type (bar). Framed as a scoreboard: wins celebrated, losses shown plainly with the BUST stamp.
- `/pick/:id`: shareable page per pick, laid out as the playing-card pick card, with OG tags so links preview well on social. These get posted as receipts.
- `/admin` (Supabase auth, admins only): post a pick (with parlay leg builder and team picker), list pending picks, manual grading with a required reason, and the unmatched-team-names list (Phase 6).
- Auto-grading: Netlify Scheduled Function every 30 min. Finds pending picks whose events finished, pulls final scores from the odds provider's scores endpoint (`ODDS_API_KEY`, behind an adapter so I can swap providers), grades moneyline/spread/total automatically. Props and anything uncertain get flagged for manual grading in /admin. Never guess.

**Money rain hooks:**
- `/pick/:id`: if status is `win`, animate the brass PAID stamp onto the card ~400 ms after render and call `MoneyRain.play({ force: true })` at the same moment.
- `/record`: store the newest graded pick id the visitor has seen in localStorage (wrap every read/write in try/catch). On load, if there are new wins since their last visit, call `MoneyRain.play()` once and briefly highlight those rows. First-time visitors get nothing.

---

## PHASE 4 — Bet tracker

- Magic-link login. `/tracker` dashboard: same headline stats as the ledger, in the user's unit size and currency.
- Add-bet form reusing parlay maths to show payout before saving.
- Settle bets: win / loss / push / void / cash-out with amount.
- Breakdown by sport, book, market, tag; profit-over-time chart.
- CSV export.
- "Tail this pick" button on every ledger pick and pick page, pre-filling the add-bet form (sets source_pick_id).
- Empty state: one sentence explaining the tool + "Add your first bet".

**Money rain hook:** call `MoneyRain.play()` when a bet is settled as `win`, or as a cash-out with profit > 0.

---

## PHASE 5 — Money rain rules (verify across the site)

- `/js/money-rain.js` is loaded (with `defer`) ONLY on `/tools/parlay-calculator`, `/record`, `/pick/:id`, `/tracker`.
- It plays ONLY on the triggers defined above. Never on the homepage, other calculators, admin pages, scroll, page load without a win, or as a looping background.
- Do not modify money-rain.js behaviour (cooldown, reduced-motion skip, idle preload, fades, mobile file).
- Test on a phone-sized viewport and desktop, and with reduced motion turned on (it must not play).

---

## PHASE 6 — Team logos (static files, already provided)

All 124 logos are already in `/media/team-logos/{league}/{abbr}-{size}.webp` (leagues nfl, nba, mlb, nhl; sizes 128 and 64). Do not fetch logos from any API or website, and do not scrape or hotlink sportslogos.net.

1. Matching: normaliser + `team_aliases` so names from the odds/scores provider map to our teams. /admin lists unmatched team names from picks and odds with one-click linking to a team.
2. Frontend helper `teamLogo(team, size)` used everywhere (odds board, pick cards, ledger, tracker, admin team picker). Returns `<img src="/media/team-logos/{league}/{abbr}-{size}.webp" loading="lazy" decoding="async" width height alt="{team name}">`. Use 64 for tables and lists, 128 for pick cards and pick pages.
3. Each logo sits on a small ivory (`#F6F0E1`) circle so dark logos stay visible on emerald.
4. If a file fails to load (`onerror`), swap in a fallback badge: the abbreviation on the team's primary colour, same size. The layout must never shift or break.
5. Adding leagues later (NCAA, EPL, UFC): the same folder pattern and helper must work by dropping in a new league folder and seeding its teams. No code changes beyond the seed.
6. Usage rule: team logos on the website only, to identify teams in odds tables, picks, and records. Never in the Sharksheet logo, merch, ads, or social templates.

---

## PHASE 7 — Social templates + final QA

### Templates
Match the style of the ready-made assets in `/brand/logo/7-applications/` (story cover, X header). HTML/SVG templates exportable as PNG at 1080×1350 (feed) and 1080×1920 (story/TikTok cover):
- Pick card (single pick and parlay)
- Weekly record recap
- PAID and BUST stamp variants
- Calculator tip card
No team logos in these: team name + a thin team-colour stripe. Compliance line at the bottom in ivory muted: "21+. For entertainment only. Gambling problem? Call 1-800-GAMBLER."

### QA checklist (run it and report results)
- `/tests.html` all green.
- Lighthouse on mobile for `/`, `/tools/parlay-calculator`, `/record`: performance ≥ 90, accessibility ≥ 95. Fix what fails.
- No secrets in any frontend file.
- Inserting a pick after event_start fails; editing or deleting a pick fails.
- A user cannot read another user's bets.
- All 124 seeded teams have a matching logo file (write a quick check that lists any team whose logo path 404s).
- Every team on every page shows a logo or a clean fallback badge.
- Money rain plays only on its four triggers and never with reduced motion on.
- Every page has the compliance footer.
