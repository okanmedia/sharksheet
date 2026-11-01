/*
  markets-page.js — /markets/: one row per moneyline side.
    Open / now   the fair price 48 hours ago and now (books' margin removed, averaged), from moneyline_moves()
    Move         how far the fair price has moved, in cents (-110 to -125 is 15 cents)
    Best         the best price among the visitor's books (tap to add to the slip)
    EV           the best price against the OTHER books' fair odds (same method as the +EV finder)
  Signals (chips, worked out here, never hand-picked):
    +EV    the best price beats the other books' fair odds
    Arb    backing both sides at their best prices returns more than you stake
    Steam  the fair price moved 10 cents or more in 48 hours
*/
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => window.Teams.esc(s == null ? "" : s);
  const U = window.OddsUI;
  const O = window.Odds;
  const STEAM_CENTS = 10;
  const SIGNAL_LABEL = { ev: "+EV", arb: "Arb", steam: "Steam" };

  const fairAmerican = (p) => Math.round(O.decimalToAmerican(1 / p));
  /** American price on a straight "cents" scale, so moves across even money add up: +105 -> 5, -110 -> -10. */
  const cents = (a) => (a >= 100 ? a - 100 : a + 100);

  function rows(markets, moves, teams) {
    const moveOf = new Map(moves.map((m) => [m.event_id + ":" + m.outcome, m]));
    const out = [];
    for (const m of markets.filter((x) => x.market === "moneyline")) {
      if (!m.books.length) continue;
      // Best price per side, and where.
      const best = m.sides.map((_, i) => m.books.reduce((a, b) => (U.payoutKey(b.prices[i]) > U.payoutKey(a.prices[i]) ? b : a)));
      const isArb = best.reduce((sum, b, i) => sum + 1 / O.americanToDecimal(b.prices[i]), 0) < 1;
      m.sides.forEach((side, i) => {
        const at = best[i];
        const others = m.books.filter((b) => b.bookId !== at.bookId);
        const ev = others.length >= 2 ? O.expectedValue(at.prices[i], O.consensusNoVig(others.map((b) => b.prices))[i]) : null;
        const mv = moveOf.get(m.game.event_id + ":" + side);
        const open = mv && mv.open_prob ? fairAmerican(Number(mv.open_prob)) : null;
        const now = mv && mv.now_prob ? fairAmerican(Number(mv.now_prob)) : null;
        const move = open !== null && now !== null ? Math.abs(cents(now) - cents(open)) : null;
        const towards = mv && mv.open_prob && mv.now_prob ? Number(mv.now_prob) > Number(mv.open_prob) : null;
        const signals = [];
        if (ev !== null && ev > 0) signals.push("ev");
        if (isArb) signals.push("arb");
        if (move !== null && move >= STEAM_CENTS) signals.push("steam");
        out.push({ game: m.game, side, price: at.prices[i], bookId: at.bookId, ev, open, now, move, towards, signals });
      });
    }
    return out;
  }

  function render(list, teams) {
    const signal = (document.querySelector('#mb-signal input:checked') || {}).value || "";
    const shown = signal ? list.filter((r) => r.signals.includes(signal)) : list;
    if (!shown.length) return '<p class="notice-box">Nothing on the board ' + (signal ? "with the " + SIGNAL_LABEL[signal] + " signal " : "") + "right now.</p>";
    const abbr = (id) => {
      const t = teams.get(id);
      return t ? t.abbreviation.toUpperCase() : "";
    };
    return (
      (shown.some((r) => r.game.is_sample) ? '<p class="sample-banner"><strong>Sample data.</strong> Made-up odds for previewing the site.</p>' : "") +
      '<div class="table-wrap"><table class="table board-table"><thead><tr>' +
      '<th scope="col">Side</th><th scope="col" class="num">Open</th><th scope="col" class="num">Now</th><th scope="col" class="num">Move</th>' +
      '<th scope="col">Best price</th><th scope="col" class="num">EV</th><th scope="col">Signals</th></tr></thead><tbody>' +
      shown.map((r) => {
        const label = U.pickLabel("moneyline", r.side, null, teams, r.game);
        const leg = U.slipLeg(r.game, "moneyline", r.side, null, r.price, r.bookId, teams);
        return (
          "<tr>" +
          '<th scope="row"><a href="/game/?id=' + r.game.event_id + '">' + esc(label) + "</a>" +
          '<span class="muted board-table__ctx">' + esc(abbr(r.game.away_team_id) + " @ " + abbr(r.game.home_team_id) + " · " + window.Ledger.leagueLabel(r.game.league)) + "</span></th>" +
          '<td class="num">' + (r.open !== null ? esc(U.price(r.open)) : "—") + "</td>" +
          '<td class="num">' + (r.now !== null ? esc(U.price(r.now)) : "—") + "</td>" +
          '<td class="num">' + (r.move !== null ? (r.move === 0 ? "0¢" : (r.towards ? "▲ " : "▼ ") + r.move + "¢") : "—") + "</td>" +
          '<td><button type="button" class="price-btn price-btn--best" data-slip-leg="' + esc(JSON.stringify(leg)) + '" aria-label="Add ' + esc(label + " " + U.price(r.price) + " at " + U.bookName(r.bookId)) + ' to bet slip">' +
          '<span class="num">' + esc(U.price(r.price)) + "</span> <span class=\"board-table__book\">" + esc(U.bookName(r.bookId)) + "</span></button></td>" +
          '<td class="num">' + (r.ev === null ? "—" : (r.ev > 0 ? "+" : "") + (r.ev * 100).toFixed(1) + "%") + "</td>" +
          '<td><span class="signal-chips">' + r.signals.map((s) => '<span class="chip chip--sm" data-chip="' + s + '"></span><span class="visually-hidden">' + SIGNAL_LABEL[s] + "</span>").join("") + "</span></td>" +
          "</tr>"
        );
      }).join("") +
      "</tbody></table></div>"
    );
  }

  let cache = null;

  async function load() {
    const list = $("mb-list");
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
    list.innerHTML = '<p class="muted">Loading the board…</p>';
    try {
      const league = $("mb-league").value;
      const [lines, moves, teams] = await Promise.all([
        window.DB.oddsLines(b.ids, league),
        window.DB.moneylineMoves(b.ids, new Date(Date.now() - 48 * 3600e3), league),
        window.DB.teams(),
      ]);
      cache = { list: rows(U.byMarket(lines.filter((l) => l.market === "moneyline")), moves, teams), teams };
      show();
    } catch (err) {
      console.error(err);
      list.innerHTML = '<p class="notice-box">The board couldn\'t load. Please refresh in a moment.</p>';
    }
  }

  function show() {
    if (!cache) return;
    $("mb-list").innerHTML = render(cache.list, cache.teams);
    window.Chips.renderAll($("mb-list"));
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("mb-league").addEventListener("change", load);
    $("mb-signal").addEventListener("change", show); // filtering doesn't need a reload
    $("mb-filters").addEventListener("submit", (e) => e.preventDefault());
    window.Site.onPlace(() => load());
  });
})();
