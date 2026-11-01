# Going live on Netlify

You need: the Supabase project from Phase 2, a GitHub account, a Netlify account, and a free The Odds API key.

## 1. Update the database (only if you ran schema.sql before this phase)

A fresh `schema.sql` already has everything. If you ran it earlier, run each of these that you haven't run yet, in order. For each one, run the `cat` command, copy the output, paste it into Supabase → SQL Editor, and click Run:

```
cat ~/sharksheet/supabase/migrations/002-parlay-push-pricing.sql
cat ~/sharksheet/supabase/migrations/003-bet-breakdown.sql
cat ~/sharksheet/supabase/migrations/004-odds.sql
cat ~/sharksheet/supabase/migrations/005-odds-board.sql
cat ~/sharksheet/supabase/migrations/006-odds-tools.sql
cat ~/sharksheet/supabase/migrations/007-more-sports.sql
cat ~/sharksheet/supabase/seed-mls.sql
```

- `002`: pays a winning parlay with a pushed leg correctly (Phase 3).
- `003`: the tracker's breakdown by sport, book, bet type and tag (Phase 4).
- `004`: live odds tables (merge step M2).
- `005`: the odds list (M3). `006`: the +EV finder and market board (M4).
- `007`: MLS draws, and UFC/boxing fighters added automatically (M5). Then `seed-mls.sql` adds the 30 MLS clubs.

All are safe to run twice. Then run `checks.sql` again; it should still say **All checks passed**.

## 2. Put the public Supabase values in the site

Edit `~/sharksheet/js/config.js` and fill in:
- `supabaseUrl`: the Project URL
- `supabaseAnonKey`: the anon / publishable key

These two are public by design. **Never** put the service_role / secret key in this file. The site refuses to run if you do.

## 3. Put the code on GitHub (private)

```
cd ~/sharksheet
git add -A && git commit -m "Connect Supabase"
gh repo create sharksheet --private --source . --push
```

## 4. Create the Netlify site

1. Go to https://app.netlify.com and sign up with GitHub.
2. **Add new site → Import an existing project → GitHub**, then pick `sharksheet`.
3. Build settings: leave **Build command empty**, and set **Publish directory** to `.` (a single dot). Click **Deploy**.
4. Go to **Site configuration → Environment variables → Add a variable**. Add each of these:

| Key | Value | Notes |
|---|---|---|
| `SUPABASE_URL` | Project URL | |
| `SUPABASE_ANON_KEY` | anon / publishable key | |
| `SUPABASE_SERVICE_KEY` | service_role / secret key | Tick **Contains secret values**. Scope: Functions only. |
| `ODDS_API_KEY` | from the-odds-api.com | Tick **Contains secret values**. Scores for grading, plus odds (Canadian books, and US books if you don't use SportsGameOdds). |
| `SPORTSGAMEODDS_API_KEY` | from sportsgameodds.com (optional) | Tick **Contains secret values**. US books incl. bet365 and FanDuel. |
| `ODDS_PROVIDERS` | optional | Leave empty to use every service you have a key for. `sample` shows made-up odds (labelled SAMPLE DATA) so you can preview the odds pages before paying. |
| `SPORTSGAMEODDS_POLL_MINUTES` / `THE_ODDS_API_POLL_MINUTES` | optional | How often each service is checked. Defaults 5 and 30 minutes. |

5. **Deploys → Trigger deploy → Deploy site** so the functions pick up the variables.
6. Copy your site address (like `https://sharksheet-abc123.netlify.app`). In Supabase → **Authentication → URL Configuration**, add it to Redirect URLs as `https://sharksheet-abc123.netlify.app/**`.

## 5. Make your admin account

The admin sign-in only works for accounts that already exist, so strangers can't sign up there.

1. In Supabase, go to **Authentication → Users → Add user → Create new user**. Enter your email, tick **Auto Confirm User**, and set any password (you won't use it).
2. In the SQL Editor, run this with your email:
   ```sql
   update public.profiles set is_admin = true
   where id = (select id from auth.users where email = 'YOUR-EMAIL-HERE');
   ```
3. Open `https://YOUR-SITE.netlify.app/admin/`, enter your email, and click the link in the email.

## 6. Bet tracker sign-ups

Anyone can sign up for the tracker at /tracker/ with a magic link. In Supabase → **Authentication → Sign In / Providers**, keep **Allow new users to sign up** turned on. The /admin page never creates accounts.

Before you announce the tracker, set up your own email sender (Supabase → Authentication → Emails → SMTP Settings). The built-in sender only allows a few emails per hour.

## 7. Try it

- **Post a test pick** in /admin. Choose a game that starts later today. **It's permanent.** Every pick you post stays on the public record, so make it a real pick.
- Open **/record/** and the pick's link (**/pick/1**).
- **Link preview:** paste the pick link into a message to yourself on your phone. It should show the pick's title.
- **Run the grader now** instead of waiting 30 minutes: Netlify → **Logs → Functions → grade-picks → Run now**. Its log line shows what it graded, flagged or is still waiting on.

## Live odds: how they're collected, and what they cost

Every 5 minutes the `ingest-odds` function checks whether each odds service is due (see the poll settings above), asks it for the next 7 days of NFL, NBA, MLB, NHL, MLS, UFC and boxing lines, and saves them. Only sportsbooks on our licensed list are kept; offshore books are dropped before they reach the database. Price history is kept for 30 days after each game.

Credits (check current prices on each site before choosing a plan):
- **The Odds API:** each league check costs 3 credits (Canadian books) or 9 (with US books). Leagues out of season are skipped for free. Every 30 minutes for 2 in-season leagues with US books is about 26,000 credits a month, so the free 500 is not enough for live odds.
- **SportsGameOdds:** priced by plan; see sportsgameodds.com.
- **To preview without paying:** set `ODDS_PROVIDERS` to `sample`.

Logs: Netlify → Logs → Functions → ingest-odds. Team names a service spells differently show up in /admin under "Unmatched team names"; link them once. UFC and boxing fighters are added automatically the first time a service lists them (they show their initials until you add photos); fights are always graded by hand in /admin, because the scores feed doesn't cover them.

## How grading works

- **Timing:** every 30 minutes, picks whose game started 2.5+ hours ago are checked against final scores.
- **Automatic:** moneylines, spreads and totals are graded automatically. They score the full game, including overtime.
- **By hand:** props, other leagues, and anything it can't match are flagged in /admin ("Needs manual grading"). The same goes for games with no final score after 3 days (postponed games, doubleheaders).
- **Parlays:** they settle once every leg is graded, or as soon as one leg loses.
- **API credits:** each league check costs 2 credits, and only runs while games are waiting to be graded. The free 500 credits a month should cover a normal picks schedule.
- **Unknown team names:** names from the scores feed that don't match a team appear in /admin. Link each one once.

## Running the tests

```
cd ~/sharksheet
node --test netlify/functions/lib/grade.test.mjs
```
