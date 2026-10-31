# Going live on Netlify

You need: the Supabase project from Phase 2, a GitHub account, a Netlify account, and a free The Odds API key.

## 1. Update the database (only if you ran schema.sql before this phase)

A fresh `schema.sql` already has everything. If you ran it earlier, run each of these that you haven't run yet, in order. For each one, run the `cat` command, copy the output, paste it into Supabase → SQL Editor, and click Run:

```
cat ~/sharksheet/supabase/migrations/002-parlay-push-pricing.sql
cat ~/sharksheet/supabase/migrations/003-bet-breakdown.sql
```

- `002`: pays a winning parlay with a pushed leg correctly (Phase 3).
- `003`: the tracker's breakdown by sport, book, bet type and tag (Phase 4).

Both are safe to run twice. Then run `checks.sql` again; it should still say **All checks passed**.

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
| `ODDS_API_KEY` | from the-odds-api.com | Tick **Contains secret values**. |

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
