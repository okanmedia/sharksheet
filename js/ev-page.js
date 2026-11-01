/*
  ev-page.js — /ev/: prices that pay more than the fair odds from the OTHER books.
  For every game and main-line market, Odds.findPositiveEv() compares each book
  with a no-vig consensus of the others (needs at least 2 other books), so a book
  never grades itself. Same maths as Locksheet's +EV finder.
*/
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => window.Teams.esc(s == null ? "" : s);
  const U = window.OddsUI;
  const O = window.Odds;
  const MAX_ROWS = 100;

  function spots(markets, minEv) {
    const out = [];
    for (const m of markets) {
      if (m.books.length < 3) continue; // a book plus at least 2 others
      for (const s of O.findPositiveEv(m.books, { minEv, minOtherBooks: 2 })) {
        const book = m.books.find((b) => b.bookId === s.bookId);
        out.push({ ...s, game: m.game, market: m.market, outcome: m.sides[s.outcomeIndex], line: book.lines[s.outcomeIndex] });
      }
    }
    return out.sort((a, b) => b.ev - a.ev);
  }

  function row(s, teams) {
    const label = U.pickLabel(s.market, s.outcome, s.line, teams, s.game);
    const leg = U.slipLeg(s.game, s.market, s.outcome, s.line, s.price, s.bookId, teams);
    return (
      '<li class="ev-row card">' +
      '<div class="ev-row__edge"><span class="ev-row__pct num">+' + (s.ev < 0.001 ? "<0.1" : (s.ev * 100).toFixed(1)) + '%</span><span class="muted">edge</span></div>' +
      '<div class="ev-row__main"><p><strong>' + esc(label) + '</strong> <span class="num">' + esc(U.price(s.price)) + "</span> at " + esc(U.bookName(s.bookId)) + "</p>" +
      '<p class="muted"><a href="/game/?id=' + s.game.event_id + '">' + esc(s.game.name) + "</a> · " + esc(window.Ledger.leagueLabel(s.game.league)) + " · " + esc(window.Ledger.when(s.game.starts_at)) + " " + U.sampleTag(s.game.is_sample) + "</p>" +
      '<p class="muted num">Fair ' + esc(U.price(Math.round(s.fairPrice))) + " (" + O.formatPercent(s.fairProbability) + ") from " + s.consensusBooks + " other books</p></div>" +
      '<button type="button" class="btn btn--ghost btn--small" data-slip-leg="' + esc(JSON.stringify(leg)) + '" aria-label="Add ' + esc(label + " " + U.price(s.price)) + ' to bet slip">Add to slip</button>' +
      "</li>"
    );
  }

  async function load() {
    const list = $("ev-list");
    if (!window.DB.configured()) {
      list.innerHTML = '<p class="notice-box">Odds aren\'t connected yet. (Developer: fill in js/config.js.)</p>';
      return;
    }
    const b = U.books();
    $("odds-notice").innerHTML = U.notice(b.status, b.place);
    U.bindNotice($("odds-notice"));
    const code = b.place ? b.place.code : "";
    if ($("books-control").dataset.place !== code) {
      U.booksControl($("books-control"), load);
      $("books-control").dataset.place = code;
    }
    if (b.status !== "ok") {
      list.innerHTML = "";
      return;
    }
    if (b.ids.length < 3) {
      list.innerHTML = '<p class="notice-box">The +EV finder needs at least 3 sportsbooks to compare. Switch to all books, or tick more of yours.</p>';
      return;
    }
    list.innerHTML = '<p class="muted">Comparing prices…</p>';
    try {
      const [rows, teams] = await Promise.all([window.DB.oddsLines(b.ids, $("ev-league").value), window.DB.teams()]);
      const found = spots(U.byMarket(rows), Number($("ev-min").value));
      if (!found.length) {
        list.innerHTML = '<p class="notice-box">No prices beat the fair odds by that much right now. Lines move all day; check back, or lower the minimum.</p>';
        return;
      }
      list.innerHTML =
        (found.some((s) => s.game.is_sample) ? '<p class="sample-banner"><strong>Sample data.</strong> Made-up odds for previewing the site.</p>' : "") +
        '<p class="muted">' + found.length + " price" + (found.length === 1 ? "" : "s") + " above fair" + (found.length > MAX_ROWS ? ", best " + MAX_ROWS + " shown" : "") + ".</p>" +
        '<ul class="ev-list">' + found.slice(0, MAX_ROWS).map((s) => row(s, teams)).join("") + "</ul>";
    } catch (err) {
      console.error(err);
      list.innerHTML = '<p class="notice-box">Prices couldn\'t load. Please refresh in a moment.</p>';
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("ev-filters").addEventListener("change", load);
    $("ev-filters").addEventListener("submit", (e) => e.preventDefault());
    window.Site.onPlace(() => load());
  });
})();
