/*
  home.js — the home page's upcoming-games strip and "Today's games".
  Uses the same odds_board() data and game cards as /odds/.
*/
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => window.Teams.esc(s == null ? "" : s);
  const U = window.OddsUI;
  const SLATE_SIZE = 4;

  async function load() {
    const strip = $("scoreboard");
    const slate = $("slate");
    if (!window.DB.configured()) {
      strip.innerHTML = '<span class="muted">Odds coming soon.</span>';
      slate.innerHTML = "";
      return;
    }
    const b = U.books();
    $("slate-notice").innerHTML = U.notice(b.status, b.place);
    U.bindNotice($("slate-notice"));
    try {
      const [rows, teams] = await Promise.all([window.DB.oddsBoard(b.ids, null), window.DB.teams()]);
      const games = U.group(rows);
      if (!games.length) {
        strip.innerHTML = '<span class="muted">No games in the next 7 days.</span>';
        slate.innerHTML = '<p class="muted">No games with odds right now.</p>';
        return;
      }
      const abbr = (id) => {
        const t = teams.get(id);
        return t ? t.abbreviation.toUpperCase() : "";
      };
      strip.innerHTML = games
        .slice(0, 16)
        .map((g) =>
          '<a href="/game/?id=' + g.event_id + '"><span class="label">' + esc(window.Ledger.leagueLabel(g.league)) + "</span>" +
          "<strong>" + esc(abbr(g.away_team_id)) + " @ " + esc(abbr(g.home_team_id)) + "</strong>" +
          '<span class="num">' + esc(U.timeFmt.format(new Date(g.starts_at))) + "</span></a>")
        .join("");
      // Today's (or the next) games first.
      slate.innerHTML =
        (games.some((g) => g.is_sample) ? '<p class="sample-banner" style="grid-column: 1 / -1; margin: 0"><strong>Sample data.</strong> Made-up odds for previewing the site.</p>' : "") +
        games.slice(0, SLATE_SIZE).map((g) => U.gameCard(g, teams)).join("");
    } catch (err) {
      console.error(err);
      strip.innerHTML = '<span class="muted">Games couldn\'t load.</span>';
    }
  }

  document.addEventListener("DOMContentLoaded", () => window.Site.onPlace(() => load()));
})();
