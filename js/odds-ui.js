/*
  odds-ui.js — shared pieces for the odds pages (/odds/, /game/, home slate).
  Needs: places.js, site.js, odds.js, teams.js, ledger.js.

  Sportsbooks only ever appear for places where they're licensed (Places.booksFor).
  Book names link out only when Places.affiliateUrl() returns a link (off by default).

  window.OddsUI:
    books()                 { place, status: "unknown" | "none" | "ok", ids: [...] }
    notice(status, place)   HTML explaining why no prices are shown, with a location picker
    bookName(id)            "FanDuel"
    bookLink(id, place)     book name, linked only if an affiliate link is switched on for that place
    line(market, line)      "+3.5", "-1.5", "o226.5", "" for moneylines
    price(n)                "+124" / "-110"
    payoutKey(n)            sort key: bigger = better for the bettor
    sampleTag(isSample)     the SAMPLE label (sample data is always labelled)
    group(rows)             odds_board() rows -> one object per game
    gameCard(game, teams)   a game card with the best spread, total and moneyline
    LEAGUES                 ["nfl", "nba", "mlb", "nhl"]
*/
(function () {
  "use strict";

  const esc = (s) => window.Teams.esc(s == null ? "" : s);
  const LEAGUES = ["nfl", "nba", "mlb", "nhl"];

  function books() {
    const place = window.Site.place();
    if (!place) return { place: null, status: "unknown", ids: [] };
    const ids = window.Places.booksFor(place.code).map((b) => b.id);
    return { place, status: ids.length ? "ok" : "none", ids };
  }

  function notice(status, place) {
    if (status === "unknown") {
      return (
        '<div class="notice-box odds-notice"><p><strong>Where are you?</strong> We only show sportsbooks licensed where you are. ' +
        'Choose your state or province to see prices.</p><div class="field"><label for="odds-place">Your location</label>' +
        '<select class="select" id="odds-place" data-odds-place><option value="">Choose…</option>' +
        ["US", "CA"].map((c) =>
          '<optgroup label="' + (c === "US" ? "United States" : "Canada") + '">' +
          window.Places.ALL.filter((p) => p.country === c).map((p) => '<option value="' + p.code + '">' + esc(p.name) + "</option>").join("") +
          "</optgroup>").join("") +
        "</select></div></div>"
      );
    }
    if (status === "none") {
      return (
        '<div class="notice-box odds-notice"><p>Online sports betting isn\'t legal in <strong>' + esc(place.name) +
        "</strong> yet, so we don't show sportsbook prices there. The games are listed so you can follow the lines; " +
        'change your location at the bottom of the page if you\'re somewhere else.</p></div>'
      );
    }
    return "";
  }

  /** Wire up the picker in notice(). */
  function bindNotice(root) {
    const sel = root.querySelector("[data-odds-place]");
    if (sel) sel.addEventListener("change", () => sel.value && window.Site.setPlace(sel.value));
  }

  function bookName(id) {
    const b = window.Places.book(id);
    return b ? b.name : id;
  }

  function bookLink(id, place) {
    const url = place ? window.Places.affiliateUrl(id, place.code) : null;
    return url
      ? '<a href="' + esc(url) + '" rel="sponsored noopener" target="_blank">' + esc(bookName(id)) + "</a>"
      : esc(bookName(id));
  }

  function line(market, value) {
    if (market === "moneyline" || value == null) return "";
    const n = Number(value);
    if (market === "total") return String(n);
    return n === 0 ? "PK" : (n > 0 ? "+" : "") + n;
  }

  const price = (n) => window.Odds.formatAmerican(Number(n));
  const payoutKey = (n) => (n > 0 ? n : 10000 / -n);

  function sampleTag(isSample) {
    return isSample ? '<span class="sample-tag" title="Made-up odds for previewing the site">Sample data</span>' : "";
  }

  // ---------- Game cards (odds list and home page) ----------
  const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  /** odds_board rows -> one object per game. */
  function group(rows) {
    const games = new Map();
    for (const r of rows) {
      if (!games.has(r.event_id)) games.set(r.event_id, { ...r, odds: {} });
      if (r.market) games.get(r.event_id).odds[r.market + ":" + r.outcome] = r;
    }
    return [...games.values()];
  }

  function cell(o, market, side) {
    if (!o) return '<span class="odds-cell odds-cell--empty">—</span>';
    const lineText = market === "total" ? (side === "over" ? "o" : "u") + line(market, o.line) : line(market, o.line);
    return (
      '<span class="odds-cell">' +
      (lineText ? '<span class="odds-cell__line">' + esc(lineText) + "</span>" : "") +
      '<span class="odds-cell__price">' + esc(price(o.price)) + "</span>" +
      '<span class="odds-cell__book">' + esc(bookName(o.book_id)) + "</span></span>"
    );
  }

  function gameCard(g, teams) {
    const away = teams.get(g.away_team_id);
    const home = teams.get(g.home_team_id);
    const live = new Date(g.starts_at) <= new Date();
    const row = (team, side, totalSide) =>
      '<div class="game-grid__team">' + window.Teams.logo(team, 64) + "<span>" + esc(team ? team.short_name : "") + "</span></div>" +
      cell(g.odds["spread:" + side], "spread", side) +
      cell(g.odds["total:" + totalSide], "total", totalSide) +
      cell(g.odds["moneyline:" + side], "moneyline", side);
    return (
      '<a class="game-card card" href="/game/?id=' + g.event_id + '" aria-label="' + esc(g.name) + ', odds">' +
      '<div class="game-card__head"><span class="label">' + esc(window.Ledger.leagueLabel(g.league)) + "</span>" +
      '<span class="num muted">' + (live ? '<span class="live-dot" aria-hidden="true"></span>Started' : esc(timeFmt.format(new Date(g.starts_at)))) + "</span>" +
      sampleTag(g.is_sample) + "</div>" +
      '<div class="game-grid">' +
      '<span></span><span class="game-grid__h">Spread</span><span class="game-grid__h">Total</span><span class="game-grid__h">Money</span>' +
      row(away, "away", "over") + row(home, "home", "under") +
      "</div></a>"
    );
  }

  window.OddsUI = { books, notice, bindNotice, bookName, bookLink, line, price, payoutKey, sampleTag, group, gameCard, timeFmt, LEAGUES };
})();
