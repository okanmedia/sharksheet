/*
  The Odds API adapter (https://the-odds-api.com/liveapi/guides/v4/), ported from Locksheet.

  Every odds adapter exports:
    provider              id stored on each game ("theoddsapi")
    leagues               leagues it can fetch
    fetchLines(league, opts) -> [{ external_id, league, starts_at, status, observed_at,
                                   home, away, markets: [{ type, prices: [{ book_id, outcome, price, line }] }] }]

  Book names are mapped to OUR ids (js/places.js / the books table). Anything not
  mapped (offshore books) is dropped here, so it can never reach the site.

  Cost: one call = markets × regions credits. Canadian region only: 3 credits per
  league. With US books too: 9 (regions ca, us, us2).
*/

const BASE = "https://api.the-odds-api.com/v4";

const SPORT_KEYS = {
  nfl: "americanfootball_nfl",
  nba: "basketball_nba",
  mlb: "baseball_mlb",
  nhl: "icehockey_nhl",
  mls: "soccer_usa_mls",
  ufc: "mma_mixed_martial_arts",
  boxing: "boxing_boxing",
};

/** Region "ca" -> our book ids. */
const CA_BOOKS = {
  playnow_ca: "playnow",
  proline_ca_on: "proline-olg",
  sportsinteraction_ca_on: "sportsinteraction-on",
  bet99_ca_on: "bet99-on",
  betmgm_ca_on: "betmgm-on",
  betrivers_ca_on: "betrivers-on",
  pointsbetca: "pointsbet-on",
};

/** Regions "us"/"us2" -> our book ids. Offshore books (bovada, betonlineag, mybookieag, ...) deliberately absent. */
const US_BOOKS = {
  fanduel: "fanduel",
  draftkings: "draftkings",
  betmgm: "betmgm",
  williamhill_us: "caesars",
  fanatics: "fanatics",
  betrivers: "betrivers",
  espnbet: "thescore",
  hardrockbet: "hardrock",
};

const MARKET_TYPE = { h2h: "moneyline", spreads: "spread", totals: "total" };

export const provider = "theoddsapi";
export const leagues = Object.keys(SPORT_KEYS);

/** "2026-10-25T12:00:00Z": the API rejects milliseconds. */
const isoSeconds = (d) => d.toISOString().slice(0, 19) + "Z";

/** Leagues in season right now (this call is free). */
export async function activeLeagues({ apiKey = process.env.ODDS_API_KEY, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(BASE + "/sports?apiKey=" + encodeURIComponent(apiKey));
  if (!res.ok) throw new Error("The Odds API /sports: HTTP " + res.status);
  const active = new Set((await res.json()).filter((s) => s.active).map((s) => s.key));
  return leagues.filter((l) => active.has(SPORT_KEYS[l]));
}

/**
 * usBooks: also take US books from this service: true for every league (when SportsGameOdds
 * isn't set up), or a list of leagues (e.g. ["boxing"], which SportsGameOdds doesn't cover),
 * so no book ever comes from two services.
 */
export async function fetchLines(league, { apiKey = process.env.ODDS_API_KEY, usBooks = false, fetchImpl = fetch, now = new Date() } = {}) {
  const sport = SPORT_KEYS[league];
  if (!sport) return [];
  if (!apiKey) throw new Error("ODDS_API_KEY is not set in Netlify.");
  const withUs = usBooks === true || (Array.isArray(usBooks) && usBooks.includes(league));
  const books = withUs ? { ...CA_BOOKS, ...US_BOOKS } : CA_BOOKS;
  const params = new URLSearchParams({
    apiKey,
    regions: withUs ? "ca,us,us2" : "ca",
    markets: "h2h,spreads,totals",
    oddsFormat: "american",
    dateFormat: "iso",
    commenceTimeTo: isoSeconds(new Date(now.getTime() + 7 * 24 * 3600e3)),
  });
  const res = await fetchImpl(BASE + "/sports/" + sport + "/odds?" + params);
  if (!res.ok) throw new Error("The Odds API " + league + ": HTTP " + res.status);
  const raw = await res.json();
  if (!Array.isArray(raw)) throw new Error("The Odds API " + league + ": unexpected response");
  return raw.map((e) => toEvent(e, league, books, now)).filter(Boolean);
}

/** One game, checked field by field; anything malformed is skipped, never guessed. */
function toEvent(e, league, books, now) {
  if (!e || typeof e.id !== "string" || typeof e.home_team !== "string" || typeof e.away_team !== "string") return null;
  const starts = new Date(e.commence_time);
  if (Number.isNaN(starts.getTime())) return null;
  const sideOf = (name) => (name === e.home_team ? "home" : name === e.away_team ? "away" : name === "Draw" ? "draw" : null);
  const markets = new Map();
  let observed = 0;
  for (const b of Array.isArray(e.bookmakers) ? e.bookmakers : []) {
    const bookId = books[b && b.key];
    if (!bookId) continue;
    for (const m of Array.isArray(b.markets) ? b.markets : []) {
      const type = MARKET_TYPE[m && m.key];
      if (!type) continue;
      for (const o of Array.isArray(m.outcomes) ? m.outcomes : []) {
        const outcome = type === "total" ? (o.name === "Over" ? "over" : o.name === "Under" ? "under" : null) : sideOf(o.name);
        if (!outcome || !Number.isInteger(o.price) || Math.abs(o.price) < 100) continue;
        if (type !== "moneyline" && typeof o.point !== "number") continue;
        if (!markets.has(type)) markets.set(type, { type, prices: [] });
        markets.get(type).prices.push({ book_id: bookId, outcome, price: o.price, line: type === "moneyline" ? null : o.point });
      }
      observed = Math.max(observed, Date.parse(m.last_update || b.last_update || "") || 0);
    }
  }
  return {
    external_id: e.id,
    league,
    starts_at: starts.toISOString(),
    status: starts <= now ? "live" : "scheduled",
    observed_at: new Date(observed || now.getTime()).toISOString(),
    home: e.home_team,
    away: e.away_team,
    markets: [...markets.values()],
  };
}
