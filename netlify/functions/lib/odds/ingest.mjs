/*
  ingest.mjs — one odds-collection pass. Called every 5 minutes by ingest-odds.mjs.

  Which services run (Netlify environment variables):
    ODDS_PROVIDERS            comma list: "sportsgameodds,theoddsapi" (or "sample").
                              Empty = every service that has a key set.
    SPORTSGAMEODDS_API_KEY    US books incl. bet365 and FanDuel
    ODDS_API_KEY              The Odds API: Canadian/Ontario books (and US books when
                              SportsGameOdds isn't set up, so no book has two sources)
  How often each one is actually called (saves paid credits):
    SPORTSGAMEODDS_POLL_MINUTES  default 5
    THE_ODDS_API_POLL_MINUTES    default 30
  Leagues out of season are skipped (The Odds API tells us for free).
*/
import * as theOddsApi from "./the-odds-api.mjs";
import * as sportsGameOdds from "./sportsgameodds.mjs";
import * as sample from "./sample.mjs";

const minutes = (v, fallback) => (Number(v) > 0 ? Number(v) : fallback);

/** The services to run, in order, with their settings. */
export function configuredProviders(env = process.env) {
  let names = String(env.ODDS_PROVIDERS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!names.length) {
    if (env.SPORTSGAMEODDS_API_KEY) names.push("sportsgameodds");
    if (env.ODDS_API_KEY) names.push("theoddsapi");
  }
  return names.map((name) => {
    if (name === "sportsgameodds") return { name, every: minutes(env.SPORTSGAMEODDS_POLL_MINUTES, 5), mod: sportsGameOdds, opts: { apiKey: env.SPORTSGAMEODDS_API_KEY } };
    if (name === "theoddsapi") return { name, every: minutes(env.THE_ODDS_API_POLL_MINUTES, 30), mod: theOddsApi, opts: { apiKey: env.ODDS_API_KEY, usBooks: names.includes("sportsgameodds") ? ["boxing"] : true } };
    if (name === "sample") return { name, every: 60, mod: sample, opts: {} };
    throw new Error("Unknown odds provider in ODDS_PROVIDERS: " + name);
  });
}

export async function runIngest({ db, env = process.env, now = new Date(), fetchImpl = fetch, log = () => {} }) {
  const summary = { providers: {}, errors: [] };
  const state = new Map((await db.select("ingest_state", "select=provider,last_run_at")).map((r) => [r.provider, new Date(r.last_run_at)]));

  for (const p of configuredProviders(env)) {
    const last = state.get(p.name);
    if (last && now - last < p.every * 60e3 - 30e3) {
      summary.providers[p.name] = "skipped (ran " + Math.round((now - last) / 60e3) + " min ago)";
      continue;
    }
    try {
      if (p.name === "sample") {
        const teams = await db.select("teams", "select=league,name");
        const rounds = sample.sampleRounds(teams, now);
        // First run stores the whole made-up history; later runs only the latest prices.
        const todo = last ? rounds.slice(-1) : rounds;
        let result;
        for (const r of todo) result = await db.rpc("store_odds", { p_provider: "sample", p_events: r.events, p_sample: true });
        summary.providers.sample = result;
        continue;
      }
      const leagues = p.mod.activeLeagues ? await p.mod.activeLeagues({ ...p.opts, fetchImpl }) : p.mod.leagues;
      const totals = { events: 0, prices: 0, skipped: 0, leagues: leagues.join(",") };
      for (const league of leagues) {
        // One league failing (a bad response, a timeout) doesn't stop the others.
        try {
          const events = await p.mod.fetchLines(league, { ...p.opts, fetchImpl, now });
          const r = await db.rpc("store_odds", { p_provider: p.name, p_events: events });
          totals.events += r.events;
          totals.prices += r.prices;
          totals.skipped += r.skipped;
        } catch (err) {
          summary.errors.push(p.name + " " + league + ": " + err.message);
          log(p.name + " " + league + " failed: " + err.message);
        }
      }
      summary.providers[p.name] = totals;
    } catch (err) {
      summary.errors.push(p.name + ": " + err.message);
      log(p.name + " failed: " + err.message);
    }
  }

  // Once a day, drop price history for games more than 30 days old.
  const lastPrune = state.get("prune");
  if (!lastPrune || now - lastPrune > 24 * 3600e3) {
    try {
      summary.pruned = await db.rpc("prune_odds_history", { p_days: 30 });
      await db.upsert("ingest_state", { provider: "prune", last_run_at: now.toISOString() });
    } catch (err) {
      summary.errors.push("prune: " + err.message);
    }
  }
  return summary;
}
