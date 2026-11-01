/*
  game.js — /game/?id=42: one game's odds at every sportsbook licensed where the
  visitor is. The best price in each row is highlighted (spreads and totals
  only compare books on the same line). The matchup panel shows the fair odds
  (the books' margin taken out, averaged across books, via Odds.consensusNoVig),
  each side's win chance, and the book with the smallest margin. The chart shows
  how the fair win chance has moved.
*/
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => window.Teams.esc(s == null ? "" : s);
  const U = window.OddsUI;
  const O = window.Odds;
  const FIGHTS = ["ufc", "boxing"];
  const CHART_JS = "https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js";
  let chart = null;

  const id = () => {
    const v = new URLSearchParams(location.search).get("id");
    return v && /^\d+$/.test(v) ? v : null;
  };

  // Rows of the odds table: market, outcome, label.
  function rowsFor(away, home, hasDraw) {
    const a = away ? away.short_name : "Away";
    const h = home ? home.short_name : "Home";
    return [
      ["moneyline", "away", a + " to win"],
      ...(hasDraw ? [["moneyline", "draw", "Draw"]] : []),
      ["moneyline", "home", h + " to win"],
      ["spread", "away", a + " spread"],
      ["spread", "home", h + " spread"],
      ["total", "over", "Over"],
      ["total", "under", "Under"],
    ];
  }

  /** The line a price must be on to count as "main" for its row. */
  function mainLine(market, outcome, markets) {
    const m = markets.find((x) => x.type === market);
    if (!m || m.line == null || market === "moneyline") return null;
    const n = Number(m.line);
    return market === "spread" && outcome === "away" ? -n : n;
  }

  function head(ev, away, home) {
    $("game-head").innerHTML =
      '<p class="label">' + esc(window.Ledger.leagueLabel(ev.league)) + " · " + esc(window.Ledger.when(ev.starts_at)) + " " + U.sampleTag(ev.is_sample) + "</p>" +
      '<h1 class="game-title">' + window.Teams.logo(away, 128) + "<span>" + esc(away ? away.short_name : "") +
      ' <span class="at">' + (FIGHTS.includes(ev.league) ? "vs" : "at") + "</span> " + esc(home ? home.short_name : "") + "</span>" + window.Teams.logo(home, 128) + "</h1>";
    document.title = ev.name + " odds · Sharksheet";
  }

  /** Best moneyline per side, fair odds, win chance and lowest-margin book. */
  /** Moneyline outcomes in display order: away, (draw,) home. */
  const sidesOf = (prices) =>
    prices.some((p) => p.market === "moneyline" && p.outcome === "draw") ? ["away", "draw", "home"] : ["away", "home"];

  function matchup(prices, away, home, place) {
    const sides = sidesOf(prices);
    const byBook = {};
    for (const p of prices.filter((x) => x.market === "moneyline")) {
      (byBook[p.book_id] = byBook[p.book_id] || {})[p.outcome] = p.price_american;
    }
    // Only books that price every outcome can be de-margined.
    const complete = Object.entries(byBook).filter(([, v]) => sides.every((s) => v[s] != null));
    if (!complete.length) return "";
    const fair = O.consensusNoVig(complete.map(([, v]) => sides.map((s) => v[s])));
    const best = (side) => {
      const list = Object.entries(byBook).filter(([, v]) => v[side] != null);
      list.sort((x, y) => U.payoutKey(y[1][side]) - U.payoutKey(x[1][side]));
      return list[0];
    };
    const holds = complete.map(([b, v]) => [b, O.hold(sides.map((s) => O.americanToDecimal(v[s])))]).sort((x, y) => x[1] - y[1]);
    const teamOf = { away, home, draw: null };
    const nameOf = (s) => (s === "draw" ? "Draw" : teamOf[s] ? teamOf[s].short_name : s === "home" ? "Home" : "Away");
    const side = (s, i) => {
      const [b, v] = best(s);
      return (
        '<div class="matchup__side">' + (s === "draw" ? '<span class="team-logo team-logo--sm team-logo--draw" aria-hidden="true">=</span>' : window.Teams.logo(teamOf[s], 64)) +
        '<p class="matchup__name">' + esc(nameOf(s)) + "</p>" +
        '<p class="matchup__best"><span class="num">' + esc(U.price(v[s])) + "</span> at " + U.bookLink(b, place) + "</p>" +
        '<p class="muted num">Fair ' + esc(U.price(Math.round(O.decimalToAmerican(1 / fair[i])))) + " · " + O.formatPercent(fair[i]) + "</p></div>"
      );
    };
    return (
      '<section class="card matchup" aria-labelledby="matchup-h"><h2 id="matchup-h" class="label">Moneyline</h2>' +
      '<div class="matchup__sides' + (sides.length === 3 ? " matchup__sides--3" : "") + '">' + sides.map(side).join("") + "</div>" +
      '<div class="winbar" role="img" aria-label="Fair chance: ' + esc(sides.map((s, i) => nameOf(s) + " " + O.formatPercent(fair[i])).join(", ")) + '">' +
      '<span style="width:' + (fair[0] * 100).toFixed(1) + '%"></span>' +
      (sides.length === 3 ? '<span class="winbar__draw" style="width:' + (fair[1] * 100).toFixed(1) + '%"></span>' : "") + "</div>" +
      '<p class="muted matchup__note">Fair odds take the sportsbooks\' margin out and average ' + complete.length + " book" + (complete.length === 1 ? "" : "s") + ". " +
      "Smallest margin: " + U.bookLink(holds[0][0], place) + " (" + O.formatPercent(holds[0][1]) + ").</p></section>"
    );
  }

  /** What a price is called on the slip: "Mavericks ML", "Mavericks +3.5", "Over 226.5". */
  function legLabel(m, o, line, away, home) {
    const team = o === "home" ? home : o === "away" ? away : null;
    const name = team ? team.short_name : "";
    if (m === "moneyline") return o === "draw" ? "Draw" : name + " ML";
    if (m === "spread") return name + " " + U.line(m, line);
    return (o === "over" ? "Over " : "Under ") + U.line(m, line);
  }

  function table(prices, markets, rows, place, ev, away, home) {
    const bookIds = [...new Set(prices.map((p) => p.book_id))].sort((a, b) => U.bookName(a).localeCompare(U.bookName(b)));
    if (!bookIds.length) return "";
    const get = (m, o, b) => prices.find((p) => p.market === m && p.outcome === o && p.book_id === b);
    let html =
      '<section class="section" aria-labelledby="table-h"><h2 id="table-h">Every sportsbook</h2>' +
      '<p class="muted">Best price in each row is <span class="best-key">highlighted</span>. Spreads and totals only compare books on the main line. Tap a price to add it to your bet slip.</p>' +
      '<div class="table-wrap odds-table-wrap"><table class="table odds-table"><thead><tr><th scope="col">Bet</th>' +
      bookIds.map((b) => '<th scope="col">' + U.bookLink(b, place) + "</th>").join("") + "</tr></thead><tbody>";
    for (const [m, o, label] of rows) {
      const main = mainLine(m, o, markets);
      const cells = bookIds.map((b) => get(m, o, b));
      if (cells.every((c) => !c)) continue; // e.g. fights have no spreads or totals
      const eligible = cells.filter((c) => c && (main === null || Number(c.line) === main));
      const bestKey = eligible.length ? Math.max(...eligible.map((c) => U.payoutKey(c.price_american))) : null;
      html += '<tr><th scope="row">' + esc(label) + (main !== null ? ' <span class="num muted">' + esc(m === "total" ? U.line(m, main) : U.line(m, main)) + "</span>" : "") + "</th>";
      for (const c of cells) {
        if (!c) {
          html += '<td class="num muted">—</td>';
          continue;
        }
        const offLine = main !== null && Number(c.line) !== main;
        const isBest = !offLine && U.payoutKey(c.price_american) === bestKey;
        // Each price is a button that adds it to the bet slip.
        const label = legLabel(m, o, c.line, away, home);
        const leg = {
          id: ev.id + ":" + m + ":" + o, eventId: ev.id, game: ev.name, league: ev.league, label,
          market: m, outcome: o, line: c.line == null ? null : Number(c.line), price: c.price_american,
          book: c.book_id, bookName: U.bookName(c.book_id),
        };
        html +=
          '<td class="num' + (isBest ? " is-best" : "") + (offLine ? " is-off" : "") + '">' +
          '<button type="button" class="price-btn" data-slip-leg="' + esc(JSON.stringify(leg)) + '" aria-label="Add ' + esc(label + " " + U.price(c.price_american) + " at " + U.bookName(c.book_id)) + (isBest ? ", best price" : "") + ' to bet slip">' +
          (m !== "moneyline" ? '<span class="odds-table__line">' + esc(U.line(m, c.line)) + "</span> " : "") + esc(U.price(c.price_american)) + "</button></td>";
      }
      html += "</tr>";
    }
    const updated = Math.max(...prices.map((p) => Date.parse(p.updated_at)));
    return html + '</tbody></table></div><p class="muted fresh">Prices updated ' + esc(window.Ledger.when(updated)) + ". Lines move; check the sportsbook before you bet.</p></section>";
  }

  // ---------- Line movement: fair win chance over time ----------
  function series(history, sides) {
    const latest = {};
    const points = [];
    let lastHour = null;
    for (const h of history) {
      (latest[h.book_id] = latest[h.book_id] || {})[h.outcome] = h.price_american;
      const complete = Object.values(latest).filter((v) => sides.every((s) => v[s] != null));
      if (!complete.length) continue;
      const fair = O.consensusNoVig(complete.map((v) => sides.map((s) => v[s])));
      const t = new Date(h.captured_at);
      const hour = Math.floor(t / 3600e3);
      const point = { t };
      sides.forEach((s, i) => (point[s] = fair[i] * 100));
      if (hour === lastHour) points[points.length - 1] = point;
      else points.push(point);
      lastHour = hour;
    }
    return points;
  }

  function loadChartJs() {
    if (window.Chart) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = CHART_JS;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  async function drawChart(canvas, points, away, home) {
    await loadChartJs();
    const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const fmt = new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric" });
    window.Chart.defaults.color = css("--ivory-muted");
    window.Chart.defaults.font.family = css("--font-body");
    window.Chart.defaults.animation = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 400 };
    if (chart) chart.destroy();
    chart = new window.Chart(canvas, {
      type: "line",
      data: {
        labels: points.map((p) => fmt.format(p.t)),
        datasets: [
          { label: away ? away.short_name : "Away", data: points.map((p) => +p.away.toFixed(1)), borderColor: css("--ivory"), backgroundColor: css("--ivory"), borderWidth: 2, pointRadius: 0, tension: 0.2, stepped: false },
          { label: home ? home.short_name : "Home", data: points.map((p) => +p.home.toFixed(1)), borderColor: css("--brass"), backgroundColor: css("--brass"), borderWidth: 2, pointRadius: 0, tension: 0.2 },
          ...(points[0].draw != null ? [{ label: "Draw", data: points.map((p) => +p.draw.toFixed(1)), borderColor: css("--ivory-muted"), backgroundColor: css("--ivory-muted"), borderWidth: 2, borderDash: [5, 4], pointRadius: 0, tension: 0.2 }] : []),
        ],
      },
      options: {
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { boxWidth: 12 } }, tooltip: { callbacks: { label: (c) => c.dataset.label + " " + c.parsed.y + "%" } } },
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6 } }, y: { grid: { color: css("--emerald-high") }, ticks: { callback: (v) => v + "%" } } },
      },
    });
  }

  async function load() {
    const body = $("game-body");
    const gameId = id();
    if (!gameId) {
      body.innerHTML = '<p class="notice-box">That game link looks wrong. <a href="/odds/">See all odds</a>.</p>';
      return;
    }
    if (!window.DB.configured()) {
      body.innerHTML = '<p class="notice-box">Odds aren\'t connected yet. (Developer: fill in js/config.js.)</p>';
      return;
    }
    try {
      const [ev, teams] = await Promise.all([window.DB.event(gameId), window.DB.teams()]);
      if (!ev) {
        body.innerHTML = '<p class="notice-box">We couldn\'t find that game. <a href="/odds/">See all odds</a>.</p>';
        return;
      }
      const away = teams.get(ev.away_team_id);
      const home = teams.get(ev.home_team_id);
      head(ev, away, home);
      const b = U.books();
      $("odds-notice").innerHTML = U.notice(b.status, b.place);
      U.bindNotice($("odds-notice"));
      if (b.status !== "ok") {
        body.innerHTML = "";
        return;
      }
      const { markets, prices: all } = await window.DB.eventOdds(gameId);
      const marketType = new Map(markets.map((m) => [m.id, m.type]));
      const prices = all.filter((p) => b.ids.includes(p.book_id)).map((p) => ({ ...p, market: marketType.get(p.market_id) }));
      if (!prices.length) {
        body.innerHTML = '<p class="notice-box">None of the sportsbooks licensed in ' + esc(b.place.name) + " have priced this game yet.</p>";
        return;
      }
      const ml = markets.find((m) => m.type === "moneyline");
      body.innerHTML =
        (ev.is_sample ? '<p class="sample-banner"><strong>Sample data.</strong> Made-up odds for previewing the site, not real prices.</p>' : "") +
        matchup(prices, away, home, b.place) +
        '<div id="books-control"></div>' +
        table(prices, markets, rowsFor(away, home, sidesOf(prices).length === 3), b.place, ev, away, home) +
        (ml ? '<section class="section" aria-labelledby="move-h"><h2 id="move-h">How the line has moved</h2>' +
          '<p class="muted">Each team\'s fair chance to win, from the moneyline prices at books licensed in ' + esc(b.place.name) + ".</p>" +
          '<div class="card"><div class="chart-box"><canvas id="chart-move" role="img" aria-label="Fair win chance over time"></canvas></div></div></section>' : "");

      U.booksControl($("books-control"), load);

      // The chart (and Chart.js) load when it scrolls into view.
      if (ml) {
        const canvas = $("chart-move");
        new IntersectionObserver(async (entries, obs) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          obs.disconnect();
          const points = series(await window.DB.oddsHistory(ml.id, b.ids), sidesOf(prices));
          if (points.length < 2) {
            canvas.parentElement.innerHTML = '<p class="muted">Not enough price history yet.</p>';
            return;
          }
          canvas.setAttribute("aria-label", "Fair win chance over time: " + (away ? away.short_name : "Away") + " now " + points.at(-1).away.toFixed(1) + "%, " + (home ? home.short_name : "Home") + " " + points.at(-1).home.toFixed(1) + "%");
          drawChart(canvas, points, away, home).catch(() => (canvas.parentElement.innerHTML = '<p class="muted">The chart couldn\'t load.</p>'));
        }, { threshold: 0.2 }).observe(canvas);
      }
    } catch (err) {
      console.error(err);
      body.innerHTML = '<p class="notice-box">This game couldn\'t load. Please refresh in a moment.</p>';
    }
  }

  document.addEventListener("DOMContentLoaded", () => window.Site.onPlace(() => load()));
})();
