/*
  grade.mjs — pure grading rules (no network). Tested by grade.test.mjs:
    node --test netlify/functions/lib/grade.test.mjs

  The admin page writes selections in a fixed format (see js/admin.js):
    moneyline  "Lakers ML"
    spread     "Lakers -3.5"  or "Lakers PK"
    total      "Over 6.5" / "Under 6.5"
    draw       "Draw"          (soccer: the 3-way moneyline)
  Anything that doesn't match exactly returns null and is flagged for a human.
  The grader never guesses.

  Full game results only (including overtime/extra innings), which is how
  The Odds API reports final scores and how US books settle these markets.
*/

/** Same rules as normalize_team_name() in supabase/schema.sql. */
export function normalizeName(name) {
  return String(name)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip accents
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sameTeam(text, team) {
  if (!team) return false;
  const k = normalizeName(text);
  return k === normalizeName(team.short_name) || k === normalizeName(team.name);
}

function sideFor(text, home, away) {
  const isHome = sameTeam(text, home);
  const isAway = sameTeam(text, away);
  if (isHome === isAway) return null; // neither, or ambiguous
  return isHome ? "home" : "away";
}

/**
 * Read a selection. home/away are team rows ({ short_name, name }).
 * Returns { kind, side?, line? } or null when it isn't in the strict format.
 */
export function parseSelection(selection, home, away) {
  const s = String(selection || "").trim().replace(/−/g, "-"); // typographic minus
  let m;
  if (/^draw$/i.test(s)) return { kind: "moneyline", side: "draw" };
  if ((m = /^(over|under) (\d+(?:\.5)?|\d+\.0)$/i.exec(s))) {
    return { kind: "total", side: m[1].toLowerCase(), line: Number(m[2]) };
  }
  if ((m = /^(.+) ML$/i.exec(s))) {
    const side = sideFor(m[1], home, away);
    return side ? { kind: "moneyline", side } : null;
  }
  if ((m = /^(.+) (PK|[+-]\d+(?:\.5)?)$/i.exec(s))) {
    const side = sideFor(m[1], home, away);
    const line = m[2].toUpperCase() === "PK" ? 0 : Number(m[2]);
    return side ? { kind: "spread", side, line } : null;
  }
  return null;
}

/**
 * Grade a parsed selection from the final score.
 * score = { home: number, away: number }. Returns "win" | "loss" | "push".
 * threeWay: soccer's moneyline has a draw outcome, so a team's moneyline LOSES on a draw
 * (in the US leagues' 2-way moneylines a tie is a push).
 */
export function gradeSelection(parsed, score, { threeWay = false } = {}) {
  const cmp = (a, b) => (a > b ? "win" : a < b ? "loss" : "push");
  if (parsed.kind === "total") {
    const total = score.home + score.away;
    return parsed.side === "over" ? cmp(total, parsed.line) : cmp(parsed.line, total);
  }
  if (parsed.side === "draw") return score.home === score.away ? "win" : "loss";
  const mine = parsed.side === "home" ? score.home : score.away;
  const theirs = parsed.side === "home" ? score.away : score.home;
  if (parsed.kind === "moneyline") {
    const r = cmp(mine, theirs);
    return r === "push" && threeWay ? "loss" : r; // 2-way: a tie is a push; 3-way: the draw won instead
  }
  if (parsed.kind === "spread") return cmp(mine + parsed.line, theirs);
  throw new Error("Unknown selection kind " + parsed.kind);
}

/**
 * A parlay's result from its legs: any loss loses; otherwise it waits for
 * every leg; pushed/voided legs drop out (the book reprices it); no live
 * legs left means a push (or void if every leg was voided).
 */
export function parlayResult(legStatuses) {
  if (legStatuses.includes("loss")) return "loss";
  if (legStatuses.includes("pending")) return null;
  if (legStatuses.includes("win")) return "win";
  return legStatuses.every((s) => s === "void") ? "void" : "push";
}

/**
 * Find an item's game among provider events.
 * item: { external_event_id, home_team_id, away_team_id, event_start }
 * events: [{ id, commenceTime, teams: [{ teamId, ... }] }]
 * Matches by provider id first, then by the two teams (either order, for
 * neutral sites) starting within 6 hours of our start time.
 */
export function findEvent(item, events) {
  if (item.external_event_id) {
    const byId = events.find((e) => e.id === item.external_event_id);
    if (byId) return byId;
  }
  const want = [item.home_team_id, item.away_team_id].sort().join(",");
  const start = new Date(item.event_start).getTime();
  const hits = events.filter(
    (e) =>
      e.teams.map((t) => t.teamId).sort().join(",") === want &&
      Math.abs(new Date(e.commenceTime).getTime() - start) <= 6 * 3600 * 1000
  );
  return hits.length === 1 ? hits[0] : null; // two games (doubleheader) at once: leave it to a human
}
