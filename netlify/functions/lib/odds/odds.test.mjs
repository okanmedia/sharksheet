/*
  Tests for odds collection. Run from the project folder:
    node --test netlify/functions/lib/odds/odds.test.mjs
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import * as theOddsApi from "./the-odds-api.mjs";
import * as sgo from "./sportsgameodds.mjs";
import { sampleRounds } from "./sample.mjs";
import { configuredProviders, runIngest } from "./ingest.mjs";

const NOW = new Date("2026-11-01T18:00:00Z");
const json = (body, ok = true, status = 200) => async () => ({ ok, status, json: async () => body });

test("The Odds API: maps our books, drops offshore and malformed data", async () => {
  const body = [
    {
      id: "e1", commence_time: "2026-11-01T23:30:00Z", home_team: "New York Knicks", away_team: "Boston Celtics",
      bookmakers: [
        { key: "playnow_ca", markets: [
          { key: "h2h", last_update: "2026-11-01T17:55:00Z", outcomes: [{ name: "New York Knicks", price: 124 }, { name: "Boston Celtics", price: -145 }] },
          { key: "spreads", outcomes: [{ name: "New York Knicks", price: -110, point: 3 }, { name: "Boston Celtics", price: -110, point: -3 }] },
          { key: "totals", outcomes: [{ name: "Over", price: -110, point: 221.5 }, { name: "Under", price: -110 }] }, // Under has no point: dropped
        ] },
        { key: "bovada", markets: [{ key: "h2h", outcomes: [{ name: "New York Knicks", price: 300 }] }] }, // offshore: never mapped
        { key: "fanduel", markets: [{ key: "h2h", outcomes: [{ name: "New York Knicks", price: 120 }, { name: "Boston Celtics", price: -140 }] }] },
      ],
    },
    { id: "bad", commence_time: "not a date", home_team: "A", away_team: "B", bookmakers: [] },
  ];
  let url;
  const fetchImpl = async (u) => ((url = u), { ok: true, json: async () => body });
  const ca = await theOddsApi.fetchLines("nba", { apiKey: "k", fetchImpl, now: NOW });
  assert.match(url, /basketball_nba\/odds\?.*regions=ca&/);
  assert.equal(ca.length, 1);
  const e = ca[0];
  assert.deepEqual([e.home, e.away, e.status, e.observed_at], ["New York Knicks", "Boston Celtics", "scheduled", "2026-11-01T17:55:00.000Z"]);
  const books = new Set(e.markets.flatMap((m) => m.prices.map((p) => p.book_id)));
  assert.deepEqual([...books], ["playnow"]); // FanDuel only comes with usBooks; bovada never
  assert.deepEqual(e.markets.find((m) => m.type === "spread").prices[0], { book_id: "playnow", outcome: "home", price: -110, line: 3 });
  assert.equal(e.markets.find((m) => m.type === "total").prices.length, 1);

  const us = await theOddsApi.fetchLines("nba", { apiKey: "k", usBooks: true, fetchImpl, now: NOW });
  assert.match(url, /regions=ca%2Cus%2Cus2/);
  assert.ok(us[0].markets[0].prices.some((p) => p.book_id === "fanduel"));
  await assert.rejects(theOddsApi.fetchLines("nba", { apiKey: "k", fetchImpl: json({}, false, 401), now: NOW }), /HTTP 401/);
  assert.deepEqual(await theOddsApi.fetchLines("epl", { apiKey: "k", fetchImpl, now: NOW }), []);
});

test("The Odds API: only leagues in season", async () => {
  const active = await theOddsApi.activeLeagues({ apiKey: "k", fetchImpl: json([
    { key: "basketball_nba", active: true }, { key: "baseball_mlb", active: false }, { key: "icehockey_nhl", active: true },
  ]) });
  assert.deepEqual(active, ["nba", "nhl"]);
});

test("SportsGameOdds: odd ids, main lines only, pagination", async () => {
  const pages = [
    { success: true, nextCursor: "p2", data: [{
      eventID: "s1", teams: { home: { names: { long: "New York Knicks" } }, away: { names: { long: "Boston Celtics" } } },
      status: { startsAt: "2026-11-01T23:30:00Z" },
      odds: {
        "points-home-game-ml-home": { byBookmaker: { bet365: { odds: "+124", lastUpdatedAt: "2026-11-01T17:50:00Z" }, bovada: { odds: "+300" } } },
        "points-away-game-ml-away": { byBookmaker: { bet365: { odds: "-145" } } },
        "points-home-game-sp-home": { byBookmaker: { fanduel: { odds: "-110", spread: "3" }, draftkings: { odds: "-105", spread: "3.5", isMainLine: false } } },
        "points-all-game-ou-over": { byBookmaker: { fanduel: { odds: "-110", overUnder: "221.5", available: false } } },
      },
    }] },
    { success: true, data: [{ eventID: "s2", teams: { home: { names: { long: "A" } }, away: { names: { long: "B" } } }, status: { startsAt: "2026-11-02T00:00:00Z", live: true }, odds: {} }] },
  ];
  const urls = [];
  const fetchImpl = async (u, init) => { urls.push(u); assert.equal(init.headers["x-api-key"], "k"); return { ok: true, json: async () => pages[urls.length - 1] }; };
  const out = await sgo.fetchLines("nba", { apiKey: "k", fetchImpl, now: NOW });
  assert.equal(urls.length, 2);
  assert.match(urls[1], /cursor=p2/);
  assert.equal(out.length, 2);
  const ml = out[0].markets.find((m) => m.type === "moneyline").prices;
  assert.deepEqual(ml.map((p) => p.book_id + p.outcome + p.price), ["bet365home124", "bet365away-145"]);
  assert.deepEqual(out[0].markets.find((m) => m.type === "spread").prices, [{ book_id: "fanduel", outcome: "home", price: -110, line: 3 }]);
  assert.equal(out[0].markets.find((m) => m.type === "total"), undefined); // unavailable price dropped
  assert.equal(out[1].status, "live");
});

test("Which services run", () => {
  assert.deepEqual(configuredProviders({}).map((p) => p.name), []);
  const both = configuredProviders({ SPORTSGAMEODDS_API_KEY: "a", ODDS_API_KEY: "b" });
  assert.deepEqual(both.map((p) => p.name + ":" + p.every), ["sportsgameodds:5", "theoddsapi:30"]);
  assert.deepEqual(both[1].opts.usBooks, ["boxing"]); // US books from SportsGameOdds, except boxing (it doesn't cover it)
  const odds = configuredProviders({ ODDS_API_KEY: "b", THE_ODDS_API_POLL_MINUTES: "15" });
  assert.deepEqual([odds[0].name, odds[0].every, odds[0].opts.usBooks], ["theoddsapi", 15, true]);
  assert.deepEqual(configuredProviders({ ODDS_PROVIDERS: "sample" }).map((p) => p.name), ["sample"]);
  assert.throws(() => configuredProviders({ ODDS_PROVIDERS: "bovada" }), /Unknown odds provider/);
});

test("Sample odds: valid prices, history, same games every time", () => {
  const teams = ["Boston Celtics", "New York Knicks", "Miami Heat", "Chicago Bulls"].map((name) => ({ league: "nba", name }));
  const a = sampleRounds(teams, NOW);
  const b = sampleRounds(teams, NOW);
  assert.deepEqual(a, b);
  assert.equal(a.length, 7); // 48h of history up to now
  const games = a.at(-1).events;
  assert.ok(games.length >= 2);
  for (const g of games) {
    assert.notEqual(g.home, g.away);
    for (const m of g.markets) for (const p of m.prices) assert.ok(Number.isInteger(p.price) && Math.abs(p.price) >= 100, JSON.stringify(p));
  }
  assert.ok(a[0].observed_at < a.at(-1).observed_at);
});

// ---- A whole run against a fake database ----
function fakeDb(state = []) {
  const calls = [];
  return {
    calls,
    select: async (table) => (table === "ingest_state" ? state : [{ league: "nba", name: "Boston Celtics" }, { league: "nba", name: "Miami Heat" }]),
    rpc: async (fn, args) => { calls.push([fn, args]); return fn === "store_odds" ? { events: args.p_events.length, prices: 1, skipped: 0 } : 0; },
    upsert: async (t, row) => calls.push(["upsert", row]),
  };
}

test("runIngest: polls on its own schedule, keeps going when one service fails", async () => {
  const env = { SPORTSGAMEODDS_API_KEY: "a", ODDS_API_KEY: "b" };
  const fetchImpl = async (u) => {
    if (u.includes("sportsgameodds")) return { ok: false, status: 500, json: async () => ({}) };
    if (u.includes("/sports?")) return { ok: true, json: async () => [{ key: "basketball_nba", active: true }] };
    return { ok: true, json: async () => [] };
  };
  // The Odds API ran 10 minutes ago (every 30): skipped. SportsGameOdds errors. Prune runs (never ran).
  const db = fakeDb([{ provider: "theoddsapi", last_run_at: new Date(NOW - 10 * 60e3).toISOString() }]);
  const s = await runIngest({ db, env, now: NOW, fetchImpl });
  assert.match(s.providers.theoddsapi, /skipped/);
  assert.equal(s.errors.length, sgo.leagues.length); // each league reported on its own; none stops the others
  assert.match(s.errors.join(), /sportsgameodds nba: SportsGameOdds nba: HTTP 500/);
  assert.ok(db.calls.some(([fn]) => fn === "prune_odds_history"));

  // 40 minutes later: The Odds API runs, only for leagues in season.
  const db2 = fakeDb([{ provider: "theoddsapi", last_run_at: new Date(NOW - 40 * 60e3).toISOString() }, { provider: "prune", last_run_at: NOW.toISOString() }]);
  const s2 = await runIngest({ db: db2, env: { ODDS_API_KEY: "b" }, now: NOW, fetchImpl });
  assert.equal(s2.providers.theoddsapi.leagues, "nba");
  assert.deepEqual(db2.calls.map(([fn]) => fn), ["store_odds"]);
});

test("runIngest: sample stores its history on the first run only", async () => {
  const db = fakeDb([]);
  await runIngest({ db, env: { ODDS_PROVIDERS: "sample" }, now: NOW });
  const first = db.calls.filter(([fn]) => fn === "store_odds");
  assert.equal(first.length, 7);
  assert.ok(first.every(([, a]) => a.p_sample === true && a.p_provider === "sample"));
  const db2 = fakeDb([{ provider: "sample", last_run_at: new Date(NOW - 61 * 60e3).toISOString() }, { provider: "prune", last_run_at: NOW.toISOString() }]);
  await runIngest({ db: db2, env: { ODDS_PROVIDERS: "sample" }, now: NOW });
  assert.equal(db2.calls.filter(([fn]) => fn === "store_odds").length, 1);
});
