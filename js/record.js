/*
  record.js — the public ledger page (/record).

  Headline numbers and ROI-by-type come from the database functions
  pick_stats() / pick_stats_by(), so they match every other page exactly.

  Money rain: we remember the newest graded pick this visitor has seen
  (localStorage). If wins have been graded since their last visit, the rain
  plays once and those rows glow briefly. First-time visitors get nothing.
*/
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => window.Ledger.esc(s);
  const SEEN_KEY = "sharksheet:lastSeenGraded";
  // Chart.js (71 KB) loads only when the charts come into view,
  // so it doesn't slow down the first paint on phones.
  const CHART_JS = "https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js";
  let chartJs = null;
  let chartsVisible = false;
  let chartData = null;
  function loadChartJs() {
    if (!chartJs) {
      chartJs = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = CHART_JS;
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
      });
    }
    return chartJs;
  }
  function drawChartsWhenVisible(rows, byType) {
    chartData = [rows, byType];
    renderTypeBars(byType); // no library needed: draw now
    renderCharts(rows); // the headline total now; the line once Chart.js has loaded
    if (chartsVisible) loadChartJs().then(() => renderCharts(rows)).catch(() => renderCharts(rows));
  }
  let unitsChart = null;
  let newWinIds = new Set();

  function css(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function pct(n) {
    return n == null ? "—" : window.Odds.formatPercent(Number(n));
  }

  function showError(message) {
    const box = $("picks-empty");
    box.hidden = false;
    box.textContent = message;
  }

  // ---------- Headline numbers ----------
  function renderStats(s) {
    $("st-record").textContent = s.wins + "-" + s.losses + "-" + s.pushes;
    const units = Number(s.units_won);
    const unitsEl = $("st-units");
    unitsEl.textContent = window.Odds.formatUnits(units);
    unitsEl.className = "stat__value " + (units > 0 ? "profit-up" : units < 0 ? "profit-down" : "");
    $("st-risked").textContent = Number(s.units_risked).toFixed(2) + "u risked" + (s.pending ? " · " + s.pending + " pending" : "");
    $("st-roi").textContent = s.roi == null ? "—" : (s.roi > 0 ? "+" : "") + pct(s.roi);
    $("st-winrate").textContent = pct(s.win_rate);
  }

  // ---------- Table ----------
  function row(p, teams) {
    const isParlay = p.market === "parlay";
    const sub = isParlay
      ? '<span class="muted">' + esc(p.event_name) + "</span>"
      : '<span class="muted">' + window.Ledger.matchup(p, teams, 64) + "</span>";
    let resultHtml = window.Ledger.result(p.status);
    if (p.status !== "pending") {
      resultHtml +=
        '<span class="num ' + window.Ledger.profitClass(p) + '">' + window.Ledger.profitText(p) + "</span>";
    }
    if (p.status === "win") resultHtml += '<span class="mini-stamp mini-stamp--paid">Paid</span>';
    if (p.status === "loss") resultHtml += '<span class="mini-stamp mini-stamp--bust">Bust</span>';

    return (
      '<tr data-id="' + p.id + '"' + (newWinIds.has(p.id) ? ' class="row--new"' : "") + ">" +
      '<td><div class="pick-cell"><span class="chip chip--sm" data-chip="' + esc(p.content_type) + '"></span>' +
      '<div><a href="' + window.Ledger.pickUrl(p.id) + '">' + esc(p.selection) + "</a>" + sub + "</div>" +
      (p.status === "pending" && new Date(p.event_start) > new Date()
        ? '<a class="btn btn--ghost btn--small" href="/tracker/?tail=' + p.id + '" aria-label="Tail pick ' + p.id + ' in your tracker">Tail</a>'
        : "") +
      "</div></td>" +
      '<td class="num">' + window.Odds.formatAmerican(p.odds_american) + "</td>" +
      '<td class="num">' + Number(p.units) + "u</td>" +
      '<td><span class="result-cell">' + resultHtml + "</span></td>" +
      "<td>" + esc(window.Ledger.when(p.created_at)) + "</td>" +
      "</tr>"
    );
  }

  function renderTable(rows, teams) {
    const table = $("picks-table");
    const empty = $("picks-empty");
    $("picks-count").textContent = rows.length ? rows.length + (rows.length === 1 ? " pick" : " picks") : "";
    if (!rows.length) {
      table.hidden = true;
      empty.hidden = false;
      empty.textContent = "No picks match these filters yet.";
      return;
    }
    empty.hidden = true;
    table.hidden = false;
    $("picks-body").innerHTML = rows.map((p) => row(p, teams)).join("");
    window.Chips.renderAll($("picks-body"));
  }

  // ---------- Charts ----------
  /** "Return by pick type": plain HTML bars (no chart library), drawn straight away. */
  function renderTypeBars(byType) {
    const list = $("type-bars");
    const types = byType.filter((r) => r.roi != null).sort((a, b) => Number(b.roi) - Number(a.roi));
    if (!types.length) {
      list.innerHTML = '<li class="muted">No graded picks yet.</li>';
      return;
    }
    const max = Math.max(...types.map((r) => Math.abs(Number(r.roi))), 0.01);
    list.innerHTML = types
      .map((r) => {
        const roi = Number(r.roi);
        const name = r.group_key.charAt(0).toUpperCase() + r.group_key.slice(1);
        const width = Math.max(2, (Math.abs(roi) / max) * 50); // each side of the centre line is 50%
        return (
          '<li class="type-bar">' +
          '<span class="chip chip--sm" data-chip="' + esc(r.group_key) + '" data-decorative></span>' +
          '<div class="type-bar__body"><div class="type-bar__top"><strong>' + esc(name) + '</strong>' +
          '<span class="num ' + (roi > 0 ? "profit-up" : roi < 0 ? "profit-down" : "") + '">' + (roi > 0 ? "+" : "") + pct(roi) + "</span></div>" +
          '<div class="type-bar__track" aria-hidden="true"><span class="type-bar__fill ' + (roi >= 0 ? "is-up" : "is-down") +
          '" style="width:' + width.toFixed(1) + "%;" + (roi >= 0 ? "left:50%" : "right:50%") + '"></span></div>' +
          '<span class="muted num type-bar__meta">' + r.wins + "-" + r.losses + "-" + r.pushes + " · " + window.Odds.formatUnits(Number(r.units_won)) + "</span></div></li>"
        );
      })
      .join("");
    window.Chips.renderAll(list);
  }

  /** "Units over time": the running total, one dot per graded pick coloured by its result. */
  function renderCharts(rows) {
    // Cumulative units, oldest game first, graded picks only.
    const graded = rows
      .filter((p) => p.status !== "pending")
      .sort((a, b) => new Date(a.event_start) - new Date(b.event_start));
    let total = 0;
    const points = [0].concat(graded.map((p) => {
      total += Number(p.profit_units);
      return Math.round(total * 100) / 100;
    })); // the line starts at 0 units
    const totalEl = $("units-total");
    totalEl.textContent = graded.length ? window.Odds.formatUnits(total) : "—";
    totalEl.className = "chart-card__total num " + (total > 0 ? "profit-up" : total < 0 ? "profit-down" : "");
    const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
    $("units-sub").textContent = graded.length
      ? graded.length + " graded pick" + (graded.length === 1 ? "" : "s") + " since " + dayFmt.format(new Date(graded[0].event_start))
      : "No graded picks yet";
    $("chart-units").setAttribute(
      "aria-label",
      graded.length ? "Cumulative units over " + graded.length + " graded picks, now " + window.Odds.formatUnits(total) : "No graded picks yet"
    );
    if (!window.Chart || !graded.length) return; // CDN blocked: the numbers and table still work

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const muted = css("--ivory-muted");
    window.Chart.defaults.color = muted;
    window.Chart.defaults.font.family = css("--font-body");
    window.Chart.defaults.animation = reduced ? false : { duration: 500 };
    const resultColour = { win: css("--win"), loss: css("--loss"), push: css("--push"), void: css("--push") };
    const dotColours = [muted].concat(graded.map((p) => resultColour[p.status] || muted));
    const labels = ["Start"].concat(graded.map((p) => dayFmt.format(new Date(p.event_start))));
    const many = graded.length > 60;

    /** Soft brass above zero, soft red below: fills follow the line, not the chart edge. */
    const fade = (colour, up) => (ctx) => {
      const { chart } = ctx;
      if (!chart.chartArea) return colour;
      const { top, bottom } = chart.chartArea;
      const zero = chart.scales.y.getPixelForValue(0);
      const g = chart.ctx.createLinearGradient(0, up ? top : bottom, 0, zero);
      g.addColorStop(0, colour + "66");
      g.addColorStop(1, colour + "00");
      return g;
    };

    if (unitsChart) unitsChart.destroy();
    unitsChart = new window.Chart($("chart-units"), {
      type: "line",
      data: {
        labels,
        datasets: [{
          data: points,
          borderColor: css("--brass"),
          borderWidth: 2.5,
          tension: 0.25,
          fill: { target: { value: 0 }, above: fade(css("--brass"), true), below: fade(css("--loss"), false) },
          pointRadius: many ? 0 : 3.5,
          pointHoverRadius: 6,
          pointBackgroundColor: dotColours,
          pointBorderColor: css("--emerald-raised"),
          pointBorderWidth: 1.5,
        }],
      },
      options: {
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: css("--ink"),
            borderColor: css("--brass"),
            borderWidth: 1,
            padding: 10,
            titleFont: { family: css("--font-body"), weight: "600" },
            bodyFont: { family: css("--font-mono") },
            callbacks: {
              title: (items) => {
                const i = items[0].dataIndex;
                return i === 0 ? "Start" : graded[i - 1].selection + " · " + labels[i];
              },
              label: (c) => {
                const i = c.dataIndex;
                if (i === 0) return "0.00u";
                const p = graded[i - 1];
                return window.Ledger.STATUS_LABEL[p.status] + " " + window.Odds.formatUnits(Number(p.profit_units)) + "  ·  total " + window.Odds.formatUnits(c.parsed.y);
              },
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } },
          y: {
            grid: {
              color: (c) => (c.tick.value === 0 ? muted : css("--emerald-high")),
              lineWidth: (c) => (c.tick.value === 0 ? 1.5 : 1),
            },
            ticks: { callback: (v) => v + "u" },
          },
        },
      },
    });
  }

  // ---------- Money rain for wins since the last visit ----------
  function readSeen() {
    try {
      return JSON.parse(localStorage.getItem(SEEN_KEY) || "null");
    } catch (e) {
      return null;
    }
  }
  function writeSeen(value) {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(value));
    } catch (e) {
      /* private mode or storage blocked: no celebration memory, that's fine */
    }
  }

  async function checkNewWins() {
    const recent = await window.DB.select("picks", "select=id,status,graded_at&status=neq.pending&order=graded_at.desc&limit=100");
    if (!recent.length) return;
    const seen = readSeen();
    writeSeen({ id: recent[0].id, gradedAt: recent[0].graded_at });
    if (!seen || !seen.gradedAt) return; // first visit: just remember
    const since = new Date(seen.gradedAt);
    newWinIds = new Set(recent.filter((p) => p.status === "win" && new Date(p.graded_at) > since).map((p) => p.id));
    if (newWinIds.size && window.MoneyRain) window.Ledger.whenRainReady(() => window.MoneyRain.play());
  }

  // ---------- Filters ----------
  function readFilters() {
    const form = $("filters");
    return {
      sport: form.sport.value || null,
      contentType: form.contentType.value || null,
      range: form.range.value,
    };
  }

  async function render() {
    const f = readFilters();
    try {
      const [stats, byType, rows, teams] = await Promise.all([
        window.DB.pickStats(f),
        window.DB.pickStatsBy("content_type", f),
        window.DB.picks(f),
        window.DB.teams(),
      ]);
      renderStats(stats);
      renderTable(rows, teams);
      drawChartsWhenVisible(rows, byType);
    } catch (err) {
      console.error(err);
      showError("The record couldn't load. Please refresh in a moment.");
    }
  }

  async function init() {
    if (!window.DB.configured()) {
      showError("The record isn't connected yet. (Developer: fill in js/config.js.)");
      return;
    }
    const typeSel = $("f-type");
    for (const t of window.Ledger.CONTENT_TYPES) typeSel.add(new Option(t.label, t.value));

    try {
      const sports = await window.DB.select("picks", "select=sport");
      const sportSel = $("f-sport");
      for (const s of [...new Set(sports.map((r) => r.sport))].sort()) {
        sportSel.add(new Option(s.charAt(0).toUpperCase() + s.slice(1), s));
      }
      await checkNewWins();
    } catch (err) {
      console.error(err);
    }

    new IntersectionObserver(
      (entries, obs) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        obs.disconnect();
        chartsVisible = true;
        if (chartData) drawChartsWhenVisible(...chartData);
      },
      // Draw once a fifth of the charts area is on screen: right away on desktop,
      // as soon as you start scrolling on a phone.
      { threshold: 0.2 }
    ).observe(document.querySelector(".charts"));

    $("filters").addEventListener("change", () => {
      newWinIds = new Set(); // only highlight on arrival
      render();
    });
    $("filters").addEventListener("submit", (e) => e.preventDefault());
    render();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
