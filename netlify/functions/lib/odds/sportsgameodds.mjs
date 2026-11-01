/*
  SportsGameOdds adapter (https://sportsgameodds.com/docs), ported from Locksheet.
  The main source for US books, including bet365 and FanDuel. Same output as the-odds-api.mjs.

  Odds live at event.odds[oddID].byBookmaker[bookmakerID]; an oddID is
  statID-statEntityID-periodID-betTypeID-sideID, e.g. points-home-game-ml-home.
  Needs SPORTSGAMEODDS_API_KEY in Netlify.
*/

const BASE = "https://api.sportsgameodds.com/v2";

/** Their bookmaker ids -> ours. Only licensed US books; offshore never map. */
const BOOK_MAP = {
  fanduel: "fanduel",
  draftkings: "draftkings",
  betmgm: "betmgm",
  caesars: "caesars",
  fanatics: "fanatics",
  thescorebet: "thescore",
  betrivers: "betrivers",
  bet365: "bet365",
  hardrockbet: "hardrock",
  circa: "circa",
};

const LEAGUE_IDS = { nfl: "NFL", nba: "NBA", mlb: "MLB", nhl: "NHL", mls: "MLS", ufc: "UFC" }; // no boxing: The Odds API covers it

const WANTED_ML = {
  "points-home-game-ml-home": { type: "moneyline", outcome: "home" },
  "points-away-game-ml-away": { type: "moneyline", outcome: "away" },
};
/** Soccer: the 3-way regulation-time moneyline (home / draw / away), never the 2-way one. */
const WANTED_ML3 = {
  "points-home-reg-ml3way-home": { type: "moneyline", outcome: "home" },
  "points-away-reg-ml3way-away": { type: "moneyline", outcome: "away" },
  "points-all-reg-ml3way-draw": { type: "moneyline", outcome: "draw" },
};
const WANTED_LINES = {
  "points-home-game-sp-home": { type: "spread", outcome: "home" },
  "points-away-game-sp-away": { type: "spread", outcome: "away" },
  "points-all-game-ou-over": { type: "total", outcome: "over" },
  "points-all-game-ou-under": { type: "total", outcome: "under" },
};

const wantedFor = (league) => ({ ...(league === "mls" ? WANTED_ML3 : WANTED_ML), ...WANTED_LINES });

export const provider = "sportsgameodds";
export const leagues = Object.keys(LEAGUE_IDS);

const american = (s) => (typeof s === "string" && /^[+-]?\d+$/.test(s) && Math.abs(Number(s)) >= 100 ? Number(s) : null);

const statusOf = (s) => (s.cancelled ? "cancelled" : s.ended || s.finalized ? "final" : s.live || s.started ? "live" : "scheduled");

export async function fetchLines(league, { apiKey = process.env.SPORTSGAMEODDS_API_KEY, fetchImpl = fetch, now = new Date() } = {}) {
  const leagueID = LEAGUE_IDS[league];
  if (!leagueID) return [];
  if (!apiKey) throw new Error("SPORTSGAMEODDS_API_KEY is not set in Netlify.");
  const params = new URLSearchParams({
    leagueID,
    oddsAvailable: "true",
    oddID: Object.keys(wantedFor(league)).join(","),
    bookmakerID: Object.keys(BOOK_MAP).join(","),
    startsBefore: new Date(now.getTime() + 7 * 24 * 3600e3).toISOString(),
    limit: "50",
  });
  const out = [];
  let cursor;
  let pages = 0;
  do {
    if (cursor) params.set("cursor", cursor);
    const res = await fetchImpl(BASE + "/events?" + params, { headers: { "x-api-key": apiKey } });
    if (!res.ok) throw new Error("SportsGameOdds " + league + ": HTTP " + res.status);
    const body = await res.json();
    if (!body || body.success !== true) throw new Error("SportsGameOdds error: " + ((body && body.error) || "unknown"));
    for (const raw of Array.isArray(body.data) ? body.data : []) {
      const e = toEvent(raw, league, now, wantedFor(league));
      if (e) out.push(e); // one malformed game doesn't sink the league
    }
    cursor = body.nextCursor || undefined;
  } while (cursor && ++pages < 10);
  return out;
}

function toEvent(e, league, now, WANTED) {
  if (!e || typeof e.eventID !== "string" || !e.teams || !e.teams.home || !e.teams.away || !e.status) return null;
  const starts = new Date(e.status.startsAt);
  if (Number.isNaN(starts.getTime())) return null;
  const markets = new Map();
  let observed = 0;
  for (const [oddID, odd] of Object.entries(e.odds || {})) {
    const want = WANTED[oddID];
    if (!want) continue;
    for (const [bookmakerID, b] of Object.entries((odd && odd.byBookmaker) || {})) {
      const bookId = BOOK_MAP[bookmakerID];
      const price = american(b && b.odds);
      if (!bookId || price === null || b.available === false || b.isMainLine === false) continue;
      const rawLine = want.type === "spread" ? b.spread : want.type === "total" ? b.overUnder : undefined;
      const line = rawLine === undefined ? null : Number(rawLine);
      if (want.type !== "moneyline" && (line === null || Number.isNaN(line))) continue;
      if (!markets.has(want.type)) markets.set(want.type, { type: want.type, prices: [] });
      markets.get(want.type).prices.push({ book_id: bookId, outcome: want.outcome, price, line });
      observed = Math.max(observed, Date.parse(b.lastUpdatedAt || "") || 0);
    }
  }
  const name = (t) => (t.names && (t.names.long || t.names.medium)) || "";
  return {
    external_id: e.eventID,
    league,
    starts_at: starts.toISOString(),
    status: statusOf(e.status),
    observed_at: new Date(observed || now.getTime()).toISOString(),
    home: name(e.teams.home),
    away: name(e.teams.away),
    markets: [...markets.values()],
  };
}
