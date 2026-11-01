/*
  The Odds API scores adapter (https://the-odds-api.com).

  Every scores adapter exports the same thing:
    fetchFinals(league) -> [{ id, league, commenceTime, completed,
                              teams: [{ name, score, home }] }]
  score is a number, or null while the game is unfinished or unknown.

  Cost: 2 credits per call (daysFrom=3). The grader only calls this for
  leagues that have pending picks whose games should be over.
*/

const SPORT_KEYS = {
  nfl: "americanfootball_nfl",
  nba: "basketball_nba",
  mlb: "baseball_mlb",
  nhl: "icehockey_nhl",
  mls: "soccer_usa_mls", // UFC and boxing aren't covered by the scores feed: those are graded by hand
};

export const leagues = Object.keys(SPORT_KEYS);

export async function fetchFinals(league, { apiKey = process.env.ODDS_API_KEY, fetchImpl = fetch } = {}) {
  const key = SPORT_KEYS[league];
  if (!key) throw new Error("The Odds API adapter doesn't cover league " + league);
  if (!apiKey) throw new Error("ODDS_API_KEY is not set in Netlify.");

  const url =
    "https://api.the-odds-api.com/v4/sports/" + key + "/scores/?daysFrom=3&dateFormat=iso&apiKey=" + encodeURIComponent(apiKey);
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error("The Odds API " + league + ": HTTP " + res.status);
  const events = await res.json();

  return events.map((e) => {
    const scoreOf = (name) => {
      const s = (e.scores || []).find((x) => x.name === name);
      const n = s ? Number(s.score) : NaN;
      return Number.isFinite(n) ? n : null;
    };
    return {
      id: e.id,
      league,
      commenceTime: e.commence_time,
      completed: e.completed === true,
      teams: [
        { name: e.home_team, score: scoreOf(e.home_team), home: true },
        { name: e.away_team, score: scoreOf(e.away_team), home: false },
      ],
    };
  });
}
