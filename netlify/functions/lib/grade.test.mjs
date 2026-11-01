/*
  Tests for the auto-grader. Run from the project folder:
    node --test netlify/functions/lib/grade.test.mjs
  Uses Node's built-in test runner; nothing to install.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSelection, gradeSelection, parlayResult, findEvent, normalizeName } from "./grade.mjs";
import { runGrader } from "./grader.mjs";
import { fetchFinals } from "./scores/the-odds-api.mjs";
import { fillTemplate } from "../pick-page.mjs";

const LAL = { id: 1, league: "nba", name: "Los Angeles Lakers", short_name: "Lakers" };
const BOS = { id: 2, league: "nba", name: "Boston Celtics", short_name: "Celtics" };

test("normalizeName matches the database's rules", () => {
  assert.equal(normalizeName("MONTRÉAL  Canadiens."), "montreal canadiens");
  assert.equal(normalizeName("St. Louis Blues"), "st louis blues");
});

test("parseSelection reads the admin's formats and nothing else", () => {
  assert.deepEqual(parseSelection("Lakers ML", BOS, LAL), { kind: "moneyline", side: "away" });
  assert.deepEqual(parseSelection("Celtics -3.5", BOS, LAL), { kind: "spread", side: "home", line: -3.5 });
  assert.deepEqual(parseSelection("Los Angeles Lakers +7", BOS, LAL), { kind: "spread", side: "away", line: 7 });
  assert.deepEqual(parseSelection("Lakers PK", BOS, LAL), { kind: "spread", side: "away", line: 0 });
  assert.deepEqual(parseSelection("Celtics −2.5", BOS, LAL), { kind: "spread", side: "home", line: -2.5 });
  assert.deepEqual(parseSelection("Over 6.5", BOS, LAL), { kind: "total", side: "over", line: 6.5 });
  assert.deepEqual(parseSelection("under 220", BOS, LAL), { kind: "total", side: "under", line: 220 });
  // Not in the format, or not one of the two teams: a human grades it.
  assert.equal(parseSelection("Lakers to win", BOS, LAL), null);
  assert.equal(parseSelection("Knicks ML", BOS, LAL), null);
  assert.equal(parseSelection("Lakers -3.25", BOS, LAL), null);
  assert.equal(parseSelection("LeBron over 24.5 points", BOS, LAL), null);
});

test("gradeSelection: moneyline, spread, total, including pushes", () => {
  const s = { home: 104, away: 112 }; // Lakers (away) win by 8
  assert.equal(gradeSelection({ kind: "moneyline", side: "away" }, s), "win");
  assert.equal(gradeSelection({ kind: "moneyline", side: "home" }, s), "loss");
  assert.equal(gradeSelection({ kind: "moneyline", side: "home" }, { home: 20, away: 20 }), "push");
  assert.equal(gradeSelection({ kind: "spread", side: "home", line: 7.5 }, s), "loss");
  assert.equal(gradeSelection({ kind: "spread", side: "home", line: 8 }, s), "push");
  assert.equal(gradeSelection({ kind: "spread", side: "home", line: 8.5 }, s), "win");
  assert.equal(gradeSelection({ kind: "spread", side: "away", line: -7.5 }, s), "win");
  assert.equal(gradeSelection({ kind: "spread", side: "away", line: 0 }, s), "win");
  assert.equal(gradeSelection({ kind: "total", side: "over", line: 215.5 }, s), "win");
  assert.equal(gradeSelection({ kind: "total", side: "under", line: 216 }, s), "push");
  assert.equal(gradeSelection({ kind: "total", side: "under", line: 216.5 }, s), "win");
});

test("soccer: Draw picks, and a team moneyline loses on a draw", () => {
  assert.deepEqual(parseSelection("Draw", BOS, LAL), { kind: "moneyline", side: "draw" });
  const tie = { home: 1, away: 1 };
  assert.equal(gradeSelection({ kind: "moneyline", side: "draw" }, tie, { threeWay: true }), "win");
  assert.equal(gradeSelection({ kind: "moneyline", side: "draw" }, { home: 2, away: 1 }, { threeWay: true }), "loss");
  assert.equal(gradeSelection({ kind: "moneyline", side: "home" }, tie, { threeWay: true }), "loss");
  assert.equal(gradeSelection({ kind: "moneyline", side: "home" }, tie), "push"); // US leagues
});

test("parlayResult", () => {
  assert.equal(parlayResult(["win", "pending", "loss"]), "loss"); // a loss settles it early
  assert.equal(parlayResult(["win", "pending"]), null);
  assert.equal(parlayResult(["win", "push", "win"]), "win");
  assert.equal(parlayResult(["push", "void"]), "push");
  assert.equal(parlayResult(["void", "void"]), "void");
});

test("findEvent: provider id, teams in either order, and never a coin flip", () => {
  const start = "2026-11-01T23:30:00Z";
  const ev = (id, a, b, t = start) => ({ id, commenceTime: t, teams: [{ teamId: a }, { teamId: b }] });
  const item = { home_team_id: 2, away_team_id: 1, event_start: start, external_event_id: null };
  assert.equal(findEvent(item, [ev("x", 3, 4), ev("y", 1, 2)]).id, "y"); // swapped home/away still matches
  assert.equal(findEvent({ ...item, external_event_id: "x" }, [ev("x", 3, 4)]).id, "x");
  assert.equal(findEvent(item, [ev("y", 1, 2, "2026-11-03T23:30:00Z")]), null); // a different day
  assert.equal(findEvent(item, [ev("a", 1, 2), ev("b", 2, 1, "2026-11-02T02:00:00Z")]), null); // doubleheader: ambiguous
});

test("The Odds API adapter maps scores", async () => {
  const body = [
    {
      id: "e1", commence_time: "2026-11-01T23:30:00Z", completed: true,
      home_team: "Boston Celtics", away_team: "Los Angeles Lakers",
      scores: [{ name: "Boston Celtics", score: "104" }, { name: "Los Angeles Lakers", score: "112" }],
    },
    { id: "e2", commence_time: "2026-11-02T23:30:00Z", completed: false, home_team: "A", away_team: "B", scores: null },
  ];
  let calledUrl;
  const fetchImpl = async (url) => ((calledUrl = url), { ok: true, json: async () => body });
  const out = await fetchFinals("nba", { apiKey: "k", fetchImpl });
  assert.match(calledUrl, /basketball_nba\/scores\/\?daysFrom=3/);
  assert.deepEqual(out[0].teams, [
    { name: "Boston Celtics", score: 104, home: true },
    { name: "Los Angeles Lakers", score: 112, home: false },
  ]);
  assert.equal(out[1].completed, false);
  assert.equal(out[1].teams[0].score, null);
});

// ---- A whole grading run against a fake database and provider ----
function fakeDb({ picks, legs, teams }) {
  const writes = [];
  const unmatched = [];
  const rowsOf = (table) => (table === "picks" ? picks : legs);
  const db = {
    writes,
    unmatched,
    async select(table, q) {
      if (table === "teams") return teams;
      const p = new URLSearchParams(q);
      return rowsOf(table).filter((r) => {
        if (p.get("status") && r.status !== p.get("status").replace("eq.", "")) return false;
        if (p.get("market") === "neq.parlay" && r.market === "parlay") return false;
        if (p.get("market") === "eq.parlay" && r.market !== "parlay") return false;
        if (p.get("event_start") && !(r.event_start < p.get("event_start").replace("lt.", ""))) return false;
        if (p.get("pick_id")) {
          const ids = p.get("pick_id").replace(/^in\.\(|\)$/g, "").split(",").map(Number);
          if (!ids.includes(r.pick_id)) return false;
        }
        return true;
      });
    },
    async update(table, filter, body) {
      const id = Number(/id=eq\.(\d+)/.exec(filter)[1]);
      const row = rowsOf(table).find((r) => r.id === id && r.status === "pending");
      if (!row) return [];
      Object.assign(row, body);
      writes.push({ table, id, ...body });
      return [row];
    },
    async rpc(fn, args) {
      if (fn === "match_team") {
        const t = teams.find((x) => x.league === args.p_league && [x.name, x.short_name].includes(args.p_name));
        return t ? t.id : null;
      }
      if (fn === "record_unmatched_team") unmatched.push(args.p_name);
      return null;
    },
  };
  return db;
}

test("runGrader grades, waits, flags and settles parlays", async () => {
  const now = new Date("2026-11-02T06:00:00Z");
  const start = "2026-11-01T23:30:00Z";
  const base = { league: "nba", home_team_id: 2, away_team_id: 1, event_start: start, status: "pending", result_detail: null, external_event_id: null };
  const picks = [
    { ...base, id: 1, market: "moneyline", selection: "Lakers ML" },
    { ...base, id: 2, market: "spread", selection: "Celtics +8" },
    { ...base, id: 3, market: "prop", selection: "LeBron over 24.5" },
    { ...base, id: 4, market: "moneyline", selection: "Lakers to win" },
    { ...base, id: 5, market: "total", selection: "Over 6.5", league: "nhl", home_team_id: 9, away_team_id: 8 }, // game not final yet
    { ...base, id: 6, market: "parlay", selection: "a + b", league: "multi", home_team_id: null, away_team_id: null },
  ];
  const legs = [
    { ...base, id: 10, pick_id: 6, leg_number: 1, market: "moneyline", selection: "Lakers ML" },
    { ...base, id: 11, pick_id: 6, leg_number: 2, market: "total", selection: "Under 216" },
  ];
  const teams = [LAL, BOS, { id: 8, league: "nhl", name: "Edmonton Oilers", short_name: "Oilers" }, { id: 9, league: "nhl", name: "Toronto Maple Leafs", short_name: "Maple Leafs" }];
  const db = fakeDb({ picks, legs, teams });
  const provider = {
    leagues: ["nba", "nhl"],
    async fetchFinals(league) {
      if (league === "nba") {
        return [{ id: "e1", league, commenceTime: start, completed: true, teams: [
          { name: "Boston Celtics", score: 104, home: true }, { name: "LA Lakerz", score: 112, home: false }] },
        { id: "e9", league, commenceTime: start, completed: true, teams: [
          { name: "Boston Celtics", score: 104, home: true }, { name: "Los Angeles Lakers", score: 112, home: false }] }];
      }
      return [{ id: "h1", league, commenceTime: start, completed: false, teams: [
        { name: "Toronto Maple Leafs", score: 2, home: true }, { name: "Edmonton Oilers", score: 1, home: false }] }];
    },
  };

  const summary = await runGrader({ db, provider, now });
  const byId = (id) => picks.find((p) => p.id === id);
  assert.equal(byId(1).status, "win");
  assert.equal(byId(1).result_detail, "Final: Lakers 112, Celtics 104");
  assert.equal(byId(2).status, "push"); // 104 + 8 = 112
  assert.equal(byId(3).status, "pending");
  assert.match(byId(3).result_detail, /^Needs manual grading: props/);
  assert.match(byId(4).result_detail, /couldn't read the selection/);
  assert.equal(byId(5).status, "pending"); // still waiting for the final
  assert.equal(byId(5).result_detail, null);
  assert.equal(legs[0].status, "win");
  assert.equal(legs[1].status, "push"); // 216 total
  assert.equal(byId(6).status, "win"); // W + P
  assert.equal(byId(6).result_detail, "Legs: W P");
  assert.deepEqual(db.unmatched, ["LA Lakerz"]);
  assert.equal(summary.graded, 4);
  assert.equal(summary.parlaysSettled, 1);

  // Running again changes nothing (flags aren't rewritten, graded picks are left alone).
  const before = db.writes.length;
  await runGrader({ db, provider, now });
  assert.equal(db.writes.length, before);
});

test("runGrader gives up after 3 days and asks a human", async () => {
  const picks = [{ id: 1, league: "nba", market: "moneyline", selection: "Lakers ML", home_team_id: 2, away_team_id: 1,
    event_start: "2026-10-28T23:30:00Z", status: "pending", result_detail: null, external_event_id: null }];
  const db = fakeDb({ picks, legs: [], teams: [LAL, BOS] });
  const provider = { leagues: ["nba"], fetchFinals: async () => [] };
  await runGrader({ db, provider, now: new Date("2026-11-02T06:00:00Z") });
  assert.equal(picks[0].status, "pending");
  assert.match(picks[0].result_detail, /no final score found/);
});

test("pick page share tags", () => {
  const html =
    '<title>Sharksheet pick</title><meta name="description" content="x" /><link rel="canonical" href="https://sharksheet.io/record/" />' +
    '<meta property="og:title" content="x" /><meta property="og:description" content="x" /><meta property="og:url" content="x" />';
  const out = fillTemplate(html, {
    id: 42, selection: 'Lakers "ML"', odds_american: 185, units: 1, book: "FanDuel",
    event_name: "Lakers at Celtics", status: "win", created_at: "2026-11-01T18:14:00Z",
  });
  assert.match(out, /<title>Lakers &quot;ML&quot; \+185 · Sharksheet pick #42<\/title>/);
  assert.match(out, /og:url" content="https:\/\/sharksheet.io\/pick\/42"/);
  assert.match(out, /canonical" href="https:\/\/sharksheet.io\/pick\/42"/);
  assert.match(out, /og:description" content="PAID\. Lakers at Celtics\. 1u at FanDuel\. Posted 2026-11-01 18:14 UTC/);
});
