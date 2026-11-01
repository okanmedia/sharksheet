/*
  odds-ui.js — shared pieces for the odds pages (/odds/, /game/, home slate).
  Needs: places.js, site.js, odds.js, teams.js, ledger.js.

  Sportsbooks only ever appear for places where they're licensed (Places.booksFor).
  Book names link out only when Places.affiliateUrl() returns a link (off by default).

  window.OddsUI:
    books()                 { place, status: "unknown" | "none" | "ok", ids, licensed, mine }
    booksControl(el, fn)    "All books / My books" switch + checklist; fn() after changes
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
  const LEAGUES = ["nfl", "nba", "mlb", "nhl", "mls", "ufc", "boxing"];

  // ---------- My books (stored on this device; listed in the Cookie Policy) ----------
  const MY_KEY = "sharksheet:mybooks";
  function myBooks() {
    try {
      const v = JSON.parse(localStorage.getItem(MY_KEY) || "null");
      return v && Array.isArray(v.ids) ? { ids: v.ids, onlyMine: Boolean(v.onlyMine) } : { ids: [], onlyMine: false };
    } catch (e) {
      return { ids: [], onlyMine: false };
    }
  }
  function saveMyBooks(v) {
    try {
      localStorage.setItem(MY_KEY, JSON.stringify(v));
    } catch (e) {
      /* storage blocked: the choice lasts for this page only */
    }
  }

  /** Books to show: licensed where the visitor is, narrowed to "my books" when that's switched on. */
  function books() {
    const place = window.Site.place();
    if (!place) return { place: null, status: "unknown", ids: [], licensed: [], mine: false };
    const licensed = window.Places.booksFor(place.code).map((b) => b.id);
    const my = myBooks();
    const mineHere = licensed.filter((id) => my.ids.includes(id));
    const useMine = my.onlyMine && mineHere.length > 0;
    const ids = useMine ? mineHere : licensed;
    return { place, status: licensed.length ? "ok" : "none", ids, licensed, mine: useMine };
  }

  /**
   * "All books / My books" switch plus a checklist of the books licensed here.
   * onChange() is called after any change so the page can redraw.
   */
  function booksControl(el, onChange, { explain = false } = {}) {
    // Start from a clean copy so a redraw never stacks up old listeners.
    const fresh = el.cloneNode(false);
    el.replaceWith(fresh);
    el = fresh;
    const b = books();
    if (b.status !== "ok") {
      el.innerHTML = explain
        ? '<p class="muted">' + (b.status === "unknown" ? "Choose your location at the bottom of the page to see the sportsbooks licensed there." : "No sportsbooks are licensed for online betting in " + esc(b.place.name) + ".") + "</p>"
        : "";
      return;
    }
    const my = myBooks();
    const uid = "bc" + Math.random().toString(36).slice(2, 7);
    el.innerHTML =
      '<div class="books-control">' +
      '<fieldset class="choice-group"><legend>Prices from</legend><div class="choice">' +
      '<input type="radio" name="' + uid + '" id="' + uid + '-all" value="all"' + (b.mine ? "" : " checked") + '><label for="' + uid + '-all">All ' + b.licensed.length + " books</label>" +
      '<input type="radio" name="' + uid + '" id="' + uid + '-mine" value="mine"' + (b.mine ? " checked" : "") + '><label for="' + uid + '-mine">My books' + (my.ids.length ? "" : " (choose)") + "</label>" +
      "</div></fieldset>" +
      '<details class="books-control__pick"><summary>Choose my books</summary><div class="books-control__list">' +
      b.licensed.map((id) => '<label class="check"><input type="checkbox" value="' + esc(id) + '"' + (my.ids.includes(id) ? " checked" : "") + "><span>" + esc(bookName(id)) + "</span></label>").join("") +
      "</div></details></div>";
    el.addEventListener("change", (e) => {
      const cur = myBooks();
      if (e.target.type === "radio") {
        cur.onlyMine = e.target.value === "mine";
        if (cur.onlyMine && !b.licensed.some((id) => cur.ids.includes(id))) el.querySelector("details").open = true;
      } else if (e.target.type === "checkbox") {
        cur.ids = [...new Set(cur.ids.filter((id) => !b.licensed.includes(id)).concat([...el.querySelectorAll("input[type=checkbox]:checked")].map((i) => i.value)))];
      }
      saveMyBooks(cur);
      onChange();
    });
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
  // Made on first use (setting up a time-zone formatter is slow).
  let fmt = null;
  const timeFmt = { format: (d) => (fmt = fmt || new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" })).format(d) };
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
      row(away, "away", "over") +
      // Soccer: a draw row with just the moneyline.
      (g.odds["moneyline:draw"] ? '<div class="game-grid__team"><span class="team-logo team-logo--sm team-logo--draw" aria-hidden="true">=</span><span>Draw</span></div><span></span><span></span>' + cell(g.odds["moneyline:draw"], "moneyline", "draw") : "") +
      row(home, "home", "under") +
      "</div></a>"
    );
  }

  // ---------- Prices grouped by game and market (+EV finder, market board) ----------
  const SIDES = { moneyline: ["away", "home"], spread: ["away", "home"], total: ["over", "under"] };

  /**
   * odds_lines() rows -> [{ game, market, sides, books: [{ bookId, prices: [a, b], lines: [a, b] }] }]
   * Only books that price both sides are kept (the fair-odds maths needs complete markets).
   */
  function byMarket(rows) {
    const map = new Map();
    for (const r of rows) {
      const key = r.event_id + ":" + r.market;
      if (!map.has(key)) map.set(key, { game: r, market: r.market, sides: SIDES[r.market], perBook: {} });
      const m = map.get(key);
      (m.perBook[r.book_id] = m.perBook[r.book_id] || {})[r.outcome] = { price: r.price, line: r.line };
    }
    return [...map.values()].map((m) => {
      // Soccer moneylines have a draw: then a book counts only if it prices all three.
      const sides = m.market === "moneyline" && Object.values(m.perBook).some((v) => v.draw) ? ["away", "draw", "home"] : m.sides;
      return {
      game: m.game, market: m.market, sides,
      books: Object.entries(m.perBook)
        .filter(([, v]) => sides.every((s) => v[s]))
        .map(([bookId, v]) => ({ bookId, prices: sides.map((s) => v[s].price), lines: sides.map((s) => v[s].line) })),
      };
    });
  }

  /** What a pick is called: "Mavericks ML", "Mavericks +3.5", "Over 226.5". */
  function pickLabel(market, outcome, value, teams, game) {
    const team = outcome === "home" ? teams.get(game.home_team_id) : outcome === "away" ? teams.get(game.away_team_id) : null;
    const name = team ? team.short_name : "";
    if (market === "moneyline") return outcome === "draw" ? "Draw" : name + " ML";
    if (market === "spread") return name + " " + line(market, value);
    return (outcome === "over" ? "Over " : "Under ") + line(market, value);
  }

  /** A slip button's data for one price. */
  function slipLeg(game, market, outcome, value, priceValue, bookId, teams) {
    const label = pickLabel(market, outcome, value, teams, game);
    return {
      id: game.event_id + ":" + market + ":" + outcome, eventId: game.event_id, game: game.name, league: game.league, label,
      market, outcome, line: value == null ? null : Number(value), price: priceValue, book: bookId, bookName: bookName(bookId),
    };
  }

  window.OddsUI = { byMarket, pickLabel, slipLeg, SIDES, books, booksControl, myBooks, notice, bindNotice, bookName, bookLink, line, price, payoutKey, sampleTag, group, gameCard, timeFmt, LEAGUES };
})();
