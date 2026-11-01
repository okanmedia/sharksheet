/*
  Sample odds: realistic-looking made-up prices for the local demo, or for
  previewing the odds pages on Netlify before paying for an odds service
  (ODDS_PROVIDERS=sample). Every game it creates is stored with is_sample = true,
  and the site labels it SAMPLE DATA. Never mixed into real data.

  sampleRounds(teams, now) -> [{ observed_at, events }]  oldest first, so price history exists.
  teams = [{ league, name }] from the teams table.
*/

export const provider = "sample";
export const leagues = ["nfl", "nba", "mlb", "nhl", "mls"]; // no sample fights: made-up fighters would be added as real names

const US = ["fanduel", "draftkings", "betmgm", "caesars", "fanatics", "thescore", "betrivers", "bet365"];
const CA = ["playnow", "proline-olg", "sportsinteraction-on", "bet99-on", "betmgm-on"];
const SHAPE = {
  // games per day, typical total, points per 10% of win chance (for spreads)
  nfl: { perDay: 2, total: 45.5, spreadPer10: 3.5 },
  nba: { perDay: 5, total: 226.5, spreadPer10: 3 },
  mlb: { perDay: 4, total: 8.5, spreadPer10: 0 }, // run line is always ±1.5
  nhl: { perDay: 4, total: 6.5, spreadPer10: 0 }, // puck line is always ±1.5
  mls: { perDay: 3, total: 2.5, spreadPer10: 0, draw: true }, // 3-way moneyline, ±0.5 handicap
};
const HOURS_AGO = [48, 36, 24, 12, 6, 2, 0];

/** Small deterministic random generator, so the same day gives the same games. */
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function toAmerican(decimal) {
  const a = decimal >= 2 ? Math.round((decimal - 1) * 100) : Math.round(-100 / (decimal - 1));
  return a > -100 && a < 100 ? (a >= 0 ? 100 : -100) : a;
}

/** Price a side with a fair chance p and a book margin. */
const price = (p, margin) => toAmerican(1 / Math.min(0.97, p * (1 + margin)));

export function sampleRounds(teams, now = new Date()) {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rounds = HOURS_AGO.map((h) => ({ observed_at: new Date(now.getTime() - h * 3600e3).toISOString(), events: [] }));
  for (const league of leagues) {
    const pool = teams.filter((t) => t.league === league).map((t) => t.name);
    if (pool.length < 2) continue;
    const shape = SHAPE[league];
    for (let d = 0; d < 3; d++) {
      const date = new Date(day.getTime() + d * 86400e3);
      const r = rng(date.getTime() / 86400e3 + league.charCodeAt(1) * 1000);
      const shuffled = [...pool].sort(() => r() - 0.5);
      for (let g = 0; g < shape.perDay && g * 2 + 1 < shuffled.length; g++) {
        const home = shuffled[g * 2];
        const away = shuffled[g * 2 + 1];
        const starts = new Date(date.getTime() + (23 + g * 0.5) * 3600e3); // 7pm ET-ish onwards
        const baseP = 0.3 + r() * 0.4;
        // How far the market moves over 48h: most games a little, about one in five enough to count as steam.
        const drift = (r() - 0.5) * (r() < 0.2 ? 0.08 : 0.03);
        const books = [...US, ...CA].filter(() => r() > 0.15);
        // Each book's margin (4-6%) and how far its opinion strays from the market (±0.6%; a few stray further).
        const bookNoise = Object.fromEntries(books.map((b) => [b, { m: 0.04 + r() * 0.02, p: (r() - 0.5) * (r() < 0.08 ? 0.04 : 0.012), line: r() }]));
        HOURS_AGO.forEach((h, i) => {
          if (starts.getTime() - h * 3600e3 > now.getTime() + 7 * 86400e3) return;
          const p = Math.min(0.85, Math.max(0.15, baseP + drift * (i / (HOURS_AGO.length - 1))));
          const ml = [], sp = [], to = [];
          const fairSpread = shape.spreadPer10 ? -Math.round(((p - 0.5) * 10 * shape.spreadPer10) * 2) / 2 : shape.draw ? (p >= 0.5 ? -0.5 : 0.5) : (p >= 0.5 ? -1.5 : 1.5);
          const drawP = shape.draw ? 0.26 : 0; // soccer: about a quarter of games end level
          for (const b of books) {
            const n = bookNoise[b];
            const pb = Math.min(0.9, Math.max(0.1, p + n.p));
            // With a draw, the two teams share what's left (home keeps its share of the rest).
            ml.push({ book_id: b, outcome: "home", price: price(pb * (1 - drawP), n.m / 2), line: null });
            ml.push({ book_id: b, outcome: "away", price: price((1 - pb) * (1 - drawP), n.m / 2), line: null });
            if (drawP) ml.push({ book_id: b, outcome: "draw", price: price(drawP, n.m / 2), line: null });
            const homeLine = fairSpread + (shape.spreadPer10 && n.line > 0.8 ? 0.5 : 0);
            const spP = shape.spreadPer10 ? 0.5 : shape.draw ? (p >= 0.5 ? 0.42 : 0.58) : p >= 0.5 ? 0.38 : 0.62; // run/puck line / handicap
            sp.push({ book_id: b, outcome: "home", price: price(spP + n.p / 2, n.m / 2), line: homeLine });
            sp.push({ book_id: b, outcome: "away", price: price(1 - spP - n.p / 2, n.m / 2), line: -homeLine });
            const total = shape.total + (n.line > 0.85 ? 0.5 : n.line < 0.1 ? -0.5 : 0);
            to.push({ book_id: b, outcome: "over", price: price(0.5 + n.p / 3, n.m / 2), line: total });
            to.push({ book_id: b, outcome: "under", price: price(0.5 - n.p / 3, n.m / 2), line: total });
          }
          rounds[i].events.push({
            external_id: "sample-" + league + "-" + date.toISOString().slice(0, 10) + "-" + g,
            league,
            starts_at: starts.toISOString(),
            status: starts <= now ? "live" : "scheduled",
            observed_at: rounds[i].observed_at,
            home, away,
            markets: [{ type: "moneyline", prices: ml }, { type: "spread", prices: sp }, { type: "total", prices: to }],
          });
        });
      }
    }
  }
  return rounds;
}
