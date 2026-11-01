/*
  grader.mjs — one auto-grading pass. Called every 30 minutes by grade-picks.mjs.

  1. Find pending picks and parlay legs whose game started 2.5+ hours ago.
  2. Props, other leagues and selections it can't read are flagged for /admin.
  3. For the rest, pull final scores (one call per league that needs it),
     match the game, and grade moneyline / spread / total.
  4. Settle parlays whose legs are all decided (or that have a losing leg).

  Flags are written to result_detail starting "Needs manual grading:"; the
  pick stays pending until a human grades it in /admin. Never guesses.
  Every write is filtered on status=pending, so it can't overwrite a grade
  an admin saved a moment earlier.
*/
import { parseSelection, gradeSelection, parlayResult, findEvent } from "./grade.mjs";

const SETTLE_AFTER_MS = 2.5 * 3600 * 1000; // most games are over by then; unfinished ones just wait
const GIVE_UP_AFTER_MS = 3 * 24 * 3600 * 1000; // the scores feed only looks back 3 days
const FLAG = "Needs manual grading: ";
const THREE_WAY = ["mls"]; // soccer: moneylines include a draw

export async function runGrader({ db, provider, now = new Date(), log = () => {} }) {
  const summary = { graded: 0, flagged: 0, waiting: 0, parlaysSettled: 0, errors: [] };
  const cutoff = new Date(now.getTime() - SETTLE_AFTER_MS).toISOString();

  const [picks, legs, teamRows] = await Promise.all([
    db.select("picks", "status=eq.pending&market=neq.parlay&event_start=lt." + cutoff + "&select=*"),
    db.select("parlay_legs", "status=eq.pending&event_start=lt." + cutoff + "&select=*"),
    db.select("teams", "select=id,league,name,short_name"),
  ]);
  const teams = new Map(teamRows.map((t) => [t.id, t]));
  const items = [
    ...picks.map((row) => ({ table: "picks", row })),
    ...legs.map((row) => ({ table: "parlay_legs", row })),
  ];

  async function flag(item, reason) {
    const text = FLAG + reason;
    if (item.row.result_detail === text) return; // already flagged, don't rewrite
    await db.update(item.table, "id=eq." + item.row.id + "&status=eq.pending", { result_detail: text });
    summary.flagged += 1;
  }

  // ---- Sort out what can be auto-graded ----
  const auto = [];
  for (const item of items) {
    const r = item.row;
    if (r.market === "prop") {
      await flag(item, "props are graded by hand.");
      continue;
    }
    if (!provider.leagues.includes(r.league) || !r.home_team_id || !r.away_team_id) {
      await flag(item, "this league or event isn't auto-graded.");
      continue;
    }
    const parsed = parseSelection(r.selection, teams.get(r.home_team_id), teams.get(r.away_team_id));
    if (!parsed || parsed.kind !== r.market) {
      await flag(item, "couldn't read the selection \"" + r.selection + "\".");
      continue;
    }
    auto.push({ ...item, parsed });
  }

  // ---- Final scores, one call per league ----
  const eventsByLeague = new Map();
  const matchCache = new Map();
  for (const league of new Set(auto.map((a) => a.row.league))) {
    try {
      const events = await provider.fetchFinals(league);
      for (const e of events) {
        for (const t of e.teams) {
          const key = league + "|" + t.name;
          if (!matchCache.has(key)) {
            const id = await db.rpc("match_team", { p_name: t.name, p_league: league });
            if (id == null) await db.rpc("record_unmatched_team", { p_name: t.name, p_league: league, p_source: "scores" });
            matchCache.set(key, id);
          }
          t.teamId = matchCache.get(key);
        }
      }
      eventsByLeague.set(league, events);
    } catch (err) {
      summary.errors.push(String(err.message || err));
      log("scores failed for " + league + ": " + err.message);
    }
  }

  // ---- Grade ----
  for (const item of auto) {
    const r = item.row;
    const events = eventsByLeague.get(r.league);
    if (!events) {
      summary.waiting += 1; // provider error this run; try again next time
      continue;
    }
    const age = now.getTime() - new Date(r.event_start).getTime();
    const event = findEvent(r, events);
    const ready = event && event.completed && event.teams.every((t) => t.score != null);
    if (!ready) {
      if (age > GIVE_UP_AFTER_MS) await flag(item, "no final score found (postponed, or a team name didn't match).");
      else summary.waiting += 1;
      continue;
    }
    const scoreOf = (teamId) => event.teams.find((t) => t.teamId === teamId).score;
    const score = { home: scoreOf(r.home_team_id), away: scoreOf(r.away_team_id) };
    const status = gradeSelection(item.parsed, score, { threeWay: THREE_WAY.includes(r.league) });
    const away = teams.get(r.away_team_id);
    const home = teams.get(r.home_team_id);
    const detail = "Final: " + away.short_name + " " + score.away + ", " + home.short_name + " " + score.home;
    const updated = await db.update(item.table, "id=eq." + r.id + "&status=eq.pending", { status, result_detail: detail });
    if (updated && updated.length) summary.graded += 1;
  }

  // ---- Settle parlays from their legs ----
  const parlays = await db.select("picks", "status=eq.pending&market=eq.parlay&select=id,result_detail");
  if (parlays.length) {
    const allLegs = await db.select(
      "parlay_legs",
      "pick_id=in.(" + parlays.map((p) => p.id).join(",") + ")&select=pick_id,leg_number,status&order=leg_number"
    );
    for (const p of parlays) {
      const mine = allLegs.filter((l) => l.pick_id === p.id);
      const status = parlayResult(mine.map((l) => l.status));
      if (!status) continue;
      const letters = mine.map((l) => ({ win: "W", loss: "L", push: "P", void: "V", pending: "·" })[l.status]).join(" ");
      const updated = await db.update("picks", "id=eq." + p.id + "&status=eq.pending", { status, result_detail: "Legs: " + letters });
      if (updated && updated.length) summary.parlaysSettled += 1;
    }
  }

  return summary;
}
