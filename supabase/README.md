# Supabase setup (Phase 2)

Three SQL files, run in this order in the Supabase SQL Editor:

| File | What it does | Run it |
|---|---|---|
| `schema.sql` | Tables, ledger rules, stats functions, security | Once, on a new project |
| `seed-teams.sql` | All 124 NFL/NBA/MLB/NHL teams + known name aliases | After schema; safe to re-run |
| `seed-mls.sql` | The 30 MLS clubs + name aliases | After seed-teams; safe to re-run |
| `checks.sql` | Self-test: proves the rules hold, then undoes itself | Any time |

## 1. Create the project

1. Go to https://supabase.com and sign in (GitHub sign-in is fine).
2. **New project**. Name: `sharksheet`. Region: pick the one closest to most of your visitors (East US is a good middle for US + Canada).
3. Set a strong database password and save it in your password manager. You won't need it day to day.
4. Wait about 2 minutes for the project to finish setting up.

## 2. Run the SQL

For each file, in order (`schema.sql`, then `seed-teams.sql`, then `seed-mls.sql`, then `checks.sql`):

1. Open the file on your Chromebook and copy everything:
   ```
   cat ~/sharksheet/supabase/schema.sql
   ```
   Select all the output and copy it. You can also open the file in the Text app.
2. In Supabase, go to **SQL Editor**, click **New query**, paste, and click **Run**.
3. What you should see:
   - `schema.sql`: "Success. No rows returned".
   - `seed-teams.sql`: a small table showing mlb 30, nba 30, nfl 32, nhl 32.
   - `seed-mls.sql`: mls 30.
   - `checks.sql`: one row saying **All checks passed**. If you see an error starting with `FAIL:`, send it to me.

If `schema.sql` complains that something "already exists", it has already been run. Don't run it twice.

## 3. Turn on magic-link sign-in

1. **Authentication → Sign In / Providers → Email**: make sure Email is enabled. Leave "Confirm email" on.
2. **Authentication → URL Configuration**:
   - **Site URL**: `https://sharksheet.io`
   - **Redirect URLs**: add each of these:
     - `http://localhost:8080/**` for testing on your Chromebook
     - `https://YOUR-SITE.netlify.app/**` (once Netlify gives you a name)
     - `https://sharksheet.io/**`
3. Optional: under **Authentication → Emails**, edit the "Magic Link" template so it says Sharksheet.

**Before launch:** Supabase's built-in email sender only allows a few emails per hour, which is fine for testing but not for real users. Set up your own email sender under **Authentication → Emails → SMTP Settings** (Resend, Postmark or similar) before you announce the tracker.

## 4. Make yourself the admin

1. Sign in once on the site after Phase 3 is built, or add yourself now: **Authentication → Users → Add user → Send magic link** with your email.
2. Then run this in the SQL Editor, with your email:
   ```sql
   update public.profiles set is_admin = true
   where id = (select id from auth.users where email = 'YOUR-EMAIL-HERE');
   ```
   It should say "1 row affected". Only admins can post or grade picks.

## 5. Copy your keys (needed in Phase 3)

Go to **Project Settings → API Keys** (and **Data API** for the URL). Save these in your password manager:

| Supabase shows | Our name | Where it goes |
|---|---|---|
| Project URL | `SUPABASE_URL` | Netlify env var, and the site's public config |
| `anon` / publishable key | `SUPABASE_ANON_KEY` | Netlify env var, and the site's public config (it is safe to be public) |
| `service_role` / secret key | `SUPABASE_SERVICE_KEY` | **Netlify env var only. Never in any site file, never in chat, never on GitHub.** |

We add them to Netlify in Phase 3, when the first Netlify Function exists.

## What the database guarantees

These are enforced by Postgres itself, so they hold no matter what the website does:

- **Picks are posted before the game.** The post time is the database clock, not something the browser sends. A pick (or parlay leg) whose game has already started is rejected.
- **Picks can't be edited.** Once posted, only the grade can change: `status`, `graded_at`, `result_detail`, `grade_override_reason`.
- **Changing a result needs a reason.** Regrading a win to a loss (for example) requires a new `grade_override_reason`.
- **Picks can't be deleted.** Not by admins, and not even with the service key.
- **Parlays are posted whole.** Legs can only be added in the same step as the parlay (the `post_pick` function), so no leg can be added later. A parlay needs at least 2 legs and always uses the parlay chip.
- **Only admins post and grade picks.** Everyone, signed in or not, can read them.
- **Bets are private.** Each user can only see, add, edit and delete their own bets. Admins can't see them either.
- **Nobody can make themselves an admin.** Users can only change their display name, unit size and currency.

## Stats: one source of truth

The record page, pick pages and social recaps all call the same functions, so the numbers always match:

```sql
select * from pick_stats();                                        -- all time
select * from pick_stats(p_sport => 'hockey');
select * from pick_stats(p_content_type => 'parlay', p_from => now() - interval '30 days');
select * from pick_stats_by('content_type');                       -- ROI by chip
select * from bet_stats();                                         -- the signed-in user's tracker
```

The maths matches `summarize()` in `/js/odds.js`:
- pushes count as risked but not toward win rate;
- voids are ignored;
- pending picks are counted separately.

Date filters use the game's start time.

## Team names

- `match_team('LA Clippers', 'nba')` returns a team id from any spelling. It returns nothing if the name is unknown or could mean more than one team; it never guesses.
- Names that don't match are logged in `unmatched_team_names`. In Phase 6, /admin lists them with a one-click link.
- To add a league later (NCAA, EPL, UFC): add its logo folder, insert its teams with the same columns, and you're done.
