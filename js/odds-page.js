/*
  odds-page.js — /odds/ (and /odds/?league=nba): every upcoming game with the
  main spread, total and moneyline, and the best price among the sportsbooks
  licensed where the visitor is. Prices come from the odds_board() database
  function, so the "best" logic lives in one place.
*/
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => window.Teams.esc(s == null ? "" : s);
  const U = window.OddsUI;
  const dayFmt = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric" });

  const league = () => {
    const l = new URLSearchParams(location.search).get("league");
    return U.LEAGUES.includes(l) ? l : null;
  };

  function dayLabel(d) {
    const date = new Date(d);
    const today = new Date();
    const tomorrow = new Date(Date.now() + 86400e3);
    const same = (a, b) => a.toDateString() === b.toDateString();
    return (same(date, today) ? "Today · " : same(date, tomorrow) ? "Tomorrow · " : "") + dayFmt.format(date);
  }

  const BATCH = 12;
  let renderToken = null;

  async function load() {
    const list = $("odds-list");
    const lg = league();
    document.querySelectorAll("#league-tabs a").forEach((a) => {
      const current = (a.dataset.league || null) === lg;
      a.classList.toggle("is-current", current);
      if (current) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    if (lg) document.title = window.Ledger.leagueLabel(lg) + " odds: best price at every sportsbook · Sharksheet";

    if (!window.DB.configured()) {
      list.innerHTML = '<p class="notice-box">Odds aren\'t connected yet. (Developer: fill in js/config.js.)</p>';
      return;
    }
    const b = U.books();
    // The location notice goes inside the games area, which holds its space while loading (no jump).
    const notice = U.notice(b.status, b.place);
    // Redraw the "my books" switch only when the place changes (keeps it open while you tick books).
    const code = b.place ? b.place.code : "";
    if ($("books-control").dataset.place !== code) {
      U.booksControl($("books-control"), load);
      $("books-control").dataset.place = code;
    }
    $("odds-intro").textContent = b.place && b.status === "ok"
      ? "The best price for every game across " + (b.mine ? "your " + b.ids.length + " sportsbook" + (b.ids.length === 1 ? "" : "s") : "the " + b.ids.length + " sportsbooks licensed in " + b.place.name) + "."
      : "The best price for every game across the sportsbooks licensed where you are.";

    try {
      const [rows, teams] = await Promise.all([window.DB.oddsBoard(b.ids, lg), window.DB.teams()]);
      const games = U.group(rows);
      if (!games.length) {
        list.innerHTML = notice + '<p class="notice-box">No ' + (lg ? window.Ledger.leagueLabel(lg) + " " : "") + "games with odds in the next 7 days.</p>";
        U.bindNotice(list);
        return;
      }
      list.innerHTML =
        notice +
        (games.some((g) => g.is_sample)
          ? '<p class="sample-banner"><strong>Sample data.</strong> These are made-up odds for previewing the site, not real prices.</p>'
          : "");
      U.bindNotice(list);
      // Cards go in batches: the first screenful at once, the rest a moment later, so the
      // page never freezes while a long week of games is drawn.
      const token = (renderToken = {});
      let day = "";
      let group = null;
      for (let i = 0; i < games.length; i += BATCH) {
        if (i > 0) {
          await new Promise((r) => setTimeout(r, 0));
          if (token !== renderToken) return; // a newer load (filter, location) took over
        }
        for (const g of games.slice(i, i + BATCH)) {
          const d = dayLabel(g.starts_at);
          if (d !== day) {
            list.insertAdjacentHTML("beforeend", '<h2 class="day-head">' + esc(d) + '</h2><div class="game-list"></div>');
            group = list.lastElementChild;
            day = d;
          }
          group.insertAdjacentHTML("beforeend", U.gameCard(g, teams));
        }
      }
    } catch (err) {
      console.error(err);
      list.innerHTML = '<p class="notice-box">The odds couldn\'t load. Please refresh in a moment.</p>';
    }
  }

  document.addEventListener("DOMContentLoaded", () => window.Site.onPlace(() => load()));
})();
