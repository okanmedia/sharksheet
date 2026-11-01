/*
  social-page.js — the form on /admin/social/. Reads the fields, draws the
  preview with Social.render(), and downloads PNG/SVG files.
  Loading a pick or the last 7 days reads the public ledger (no sign-in needed).
*/
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const Odds = window.Odds;
  const kind = () => $("tpl").value;
  const template = () => (kind() === "parlay" ? "pick" : kind());
  let lastSvg = "";

  // Social posts always state Eastern time.
  const etDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" });
  const etTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  const et = (d) => etDay.format(new Date(d)) + " · " + etTime.format(new Date(d)) + " ET";

  function msg(text, isError) {
    $("social-msg").textContent = text || "";
    $("social-msg").classList.toggle("status-msg--error", Boolean(isError));
  }

  function american(value) {
    try {
      return Math.round(Odds.parseAmerican(String(value).replace("−", "-")));
    } catch (e) {
      return null;
    }
  }

  // ---------- Tip presets: the numbers are worked out with odds.js, so they're always right ----------
  function preset(name) {
    if (name === "parlay") {
      const p = Odds.parlay([-110, -110, -110], 100);
      return {
        headline: "Three -110 legs don't pay +300",
        body: "Parlay odds multiply. Each -110 leg is 1.91 in decimal, so three of them pay " + Odds.formatAmerican(p.american) +
          ". Know the price before you tap place bet.",
        rows: [["Leg 1", "-110"], ["Leg 2", "-110"], ["Leg 3", "-110"], ["$100 pays", Odds.formatMoney(p.payout)]],
        cta: "Parlay calculator · sharksheet.io/tools",
      };
    }
    if (name === "hold") {
      const h = Odds.hold([1 + 100 / 110, 1 + 100 / 110]);
      return {
        headline: "The book's cut on -110 / -110",
        body: "Both sides at -110 add up to more than 100%. The extra is the sportsbook's margin, and it's why shopping for a better price matters.",
        rows: [["Side 1", "-110"], ["Side 2", "-110"], ["Book keeps", Odds.formatPercent(h, 2)]],
        cta: "Hold calculator · sharksheet.io/tools",
      };
    }
    if (name === "novig") {
      const n = Odds.noVig([Odds.americanToDecimal(-150), Odds.americanToDecimal(130)]);
      return {
        headline: "What's the fair price?",
        body: "Take the book's margin out of a -150 / +130 line and you get the odds a fair coin would pay. Beat that number and you've found value.",
        rows: [["Favourite", "-150"], ["Underdog", "+130"], ["Fair favourite", Odds.formatAmerican(n.americans[0])], ["Fair underdog", Odds.formatAmerican(n.americans[1])]],
        cta: "No-vig calculator · sharksheet.io/tools",
      };
    }
    // hedge: a $20 parlay paying $500 back, last leg live, other side at -120
    const h = Odds.hedge(20, 25, Odds.americanToDecimal(-120));
    return {
      headline: "One leg left on your parlay?",
      body: "A hedge on the other side can lock in a profit whichever way the last game goes. The calculator tells you exactly how much to bet.",
      rows: [["$20 parlay pays", Odds.formatMoney(500)], ["Other side", "-120"], ["Hedge bet", Odds.formatMoney(h.hedgeStake)], ["Locked in either way", "+" + Odds.formatMoney(h.ifHedgeWins)]],
      cta: "Hedge calculator · sharksheet.io/tools",
    };
  }

  function applyPreset() {
    const p = preset($("t-preset").value);
    $("t-headline").value = p.headline;
    $("t-body").value = p.body;
    $("t-rows").value = p.rows.map(([k, v]) => k + ": " + v).join("\n");
    $("t-cta").value = p.cta;
  }

  // ---------- Reading the form ----------
  function pickData() {
    const odds = american($("p-odds").value);
    const units = Number($("p-units").value);
    const result = $("p-result").value;
    const d = {
      headline: $("p-headline").value.trim(),
      chip: kind() === "parlay" ? "parlay" : $("p-chip").value,
      meta: $("p-meta").value.trim(),
      odds: odds == null ? $("p-odds").value.trim() : Odds.formatAmerican(odds),
      book: $("p-book").value.trim(),
      units: units > 0 ? units + "u" : "",
      posted: $("p-posted").value.trim(),
      result,
    };
    if (odds != null) {
      const dec = Odds.americanToDecimal(odds);
      d.payout = Odds.formatMoney(100 * dec).replace(".00", "");
      if (units > 0 && result === "win") d.profit = "+" + (units * (dec - 1)).toFixed(2) + "u";
      if (units > 0 && result === "loss") d.profit = "−" + units.toFixed(2) + "u";
    }
    // A typed (or loaded) result wins over the estimate, e.g. a parlay repriced after a pushed leg.
    const typed = Number($("p-profit").value.replace("−", "-").replace("u", ""));
    if ($("p-profit").value.trim() && Number.isFinite(typed) && result) {
      d.profit = (typed > 0 ? "+" : typed < 0 ? "−" : "") + Math.abs(typed).toFixed(2) + "u";
    }
    if (kind() === "parlay") {
      d.legs = $("p-legs").value.split("\n").map((l) => l.split(",").map((s) => s.trim())).filter((p) => p[0]).map(([selection, o, color]) => ({
        selection,
        odds: american(o) != null ? Odds.formatAmerican(american(o)) : o || "",
        color: /^#[0-9a-f]{6}$/i.test(color || "") ? color : null,
      }));
    } else {
      Object.assign(d, {
        away: $("p-away").value.trim(), awayColor: $("p-away-c").value,
        home: $("p-home").value.trim(), homeColor: $("p-home-c").value,
        selection: $("p-selection").value.trim(),
      });
    }
    return d;
  }

  function recapData() {
    return {
      title: $("r-title").value.trim(),
      range: $("r-range").value.trim(),
      record: $("r-record").value.trim(),
      units: $("r-units").value.trim(),
      roi: $("r-roi").value.trim(),
      winRate: $("r-winrate").value.trim(),
      picks: $("r-picks").value.split("\n").map((l) => l.split(",").map((s) => s.trim())).filter((p) => p[1]).map(([r, selection, odds, profit]) => ({
        status: { w: "win", l: "loss", p: "push", v: "void" }[(r || "").toLowerCase()] || "push",
        selection, odds, profit,
      })),
    };
  }

  function tipData() {
    return {
      headline: $("t-headline").value.trim(),
      body: $("t-body").value.trim(),
      rows: $("t-rows").value.split("\n").filter((l) => l.includes(":")).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]),
      cta: $("t-cta").value.trim(),
    };
  }

  const data = () => ({ pick: pickData, recap: recapData, tip: tipData })[template()]();

  // ---------- Preview ----------
  let pending = null;
  async function draw() {
    // Show the fields for the chosen template.
    document.querySelectorAll("[data-for]").forEach((el) => (el.hidden = !el.dataset.for.split(" ").includes(kind())));
    const job = (pending = Symbol());
    try {
      const svg = await window.Social.render(template(), $("fmt").value, data());
      if (job !== pending) return; // a newer edit is already drawing
      lastSvg = svg;
      $("preview").innerHTML = svg;
      $("preview").setAttribute("aria-label", "Preview of the " + $("tpl").selectedOptions[0].textContent + " image");
    } catch (err) {
      console.error(err);
      msg("Preview failed: " + err.message, true);
    }
  }
  let timer;
  const redraw = () => {
    clearTimeout(timer);
    timer = setTimeout(draw, 120);
  };

  // ---------- Loading from the ledger ----------
  async function loadPick() {
    const id = $("load-id").value.trim();
    if (!/^\d+$/.test(id)) return msg("Enter a pick number.", true);
    if (!window.DB.configured()) return msg("Not connected yet: fill in js/config.js.", true);
    try {
      const [p, teams] = await Promise.all([window.DB.pick(id), window.DB.teams()]);
      if (!p) return msg("No pick #" + id + ".", true);
      const legs = p.market === "parlay" ? (await window.DB.legs([p.id])).get(p.id) || [] : [];
      $("tpl").value = p.market === "parlay" ? "parlay" : "pick";
      $("p-chip").value = p.content_type;
      $("p-result").value = p.status === "win" || p.status === "loss" ? p.status : "";
      $("p-headline").value = "";
      $("p-meta").value = (p.market === "parlay" ? legs.length + "-leg parlay" : window.Ledger.leagueLabel(p.league)) + " · " + et(p.event_start);
      $("p-odds").value = Odds.formatAmerican(p.odds_american);
      $("p-book").value = p.book || "";
      $("p-units").value = Number(p.units);
      // The ledger's own figure (same as /record), e.g. a parlay repriced after a pushed leg.
      $("p-profit").value = p.status === "pending" ? "" : Number(p.profit_units).toFixed(2);
      $("p-posted").value = "Posted " + etTime.format(new Date(p.created_at)) + " ET";
      const away = teams.get(p.away_team_id);
      const home = teams.get(p.home_team_id);
      $("p-away").value = away ? away.short_name : "";
      $("p-home").value = home ? home.short_name : p.event_name;
      if (away) $("p-away-c").value = away.primary_color.toLowerCase();
      if (home) $("p-home-c").value = home.primary_color.toLowerCase();
      $("p-selection").value = p.selection;
      // A leg's stripe uses the colour of the team it backs (totals keep brass).
      $("p-legs").value = legs
        .map((l) => {
          const backed = [teams.get(l.away_team_id), teams.get(l.home_team_id)].find((t) => t && l.selection.startsWith(t.short_name));
          return [l.selection, Odds.formatAmerican(l.odds_american), backed ? backed.primary_color : ""].filter(Boolean).join(", ");
        })
        .join("\n");
      msg("Loaded pick #" + p.id + ".");
      draw();
    } catch (err) {
      msg("Couldn't load: " + err.message, true);
    }
  }

  async function loadWeek() {
    if (!window.DB.configured()) return msg("Not connected yet: fill in js/config.js.", true);
    try {
      const f = { range: "7d" };
      const [s, rows] = await Promise.all([window.DB.pickStats(f), window.DB.picks(f)]);
      const graded = rows.filter((p) => p.status !== "pending").sort((a, b) => new Date(a.event_start) - new Date(b.event_start));
      const md = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
      $("r-range").value = md.format(window.DB.rangeFrom("7d")) + " – " + md.format(new Date());
      $("r-record").value = s.wins + "-" + s.losses + "-" + s.pushes;
      $("r-units").value = Number(s.units_won).toFixed(2);
      $("r-roi").value = s.roi == null ? "—" : (s.roi > 0 ? "+" : "") + Odds.formatPercent(Number(s.roi));
      $("r-winrate").value = s.win_rate == null ? "—" : Odds.formatPercent(Number(s.win_rate));
      $("r-picks").value = graded
        .map((p) => [p.status[0].toUpperCase(), p.selection.replace(/,/g, " "), Odds.formatAmerican(p.odds_american), Number(p.profit_units).toFixed(2)].join(", "))
        .join("\n");
      msg("Loaded " + graded.length + " graded picks from the last 7 days.");
      draw();
    } catch (err) {
      msg("Couldn't load: " + err.message, true);
    }
  }

  // ---------- Downloads ----------
  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const fileName = (ext) => "sharksheet-" + kind() + "-" + $("fmt").value + "-" + new Date().toISOString().slice(0, 10) + "." + ext;

  async function downloadPng() {
    msg("Making the PNG…");
    try {
      const svg = await window.Social.exportSvg(template(), $("fmt").value, data());
      const png = await window.Social.toPng(svg, window.Social.W, window.Social.SIZES[$("fmt").value]);
      download(png, fileName("png"));
      msg("Downloaded " + fileName("png") + ".");
    } catch (err) {
      msg("Couldn't make the PNG: " + err.message, true);
    }
  }

  async function downloadSvg() {
    try {
      const svg = await window.Social.exportSvg(template(), $("fmt").value, data());
      download(new Blob([svg], { type: "image/svg+xml" }), fileName("svg"));
    } catch (err) {
      msg("Couldn't make the SVG: " + err.message, true);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    applyPreset();
    $("social-form").addEventListener("input", redraw);
    $("social-form").addEventListener("change", redraw);
    $("social-form").addEventListener("submit", (e) => e.preventDefault());
    $("t-preset").addEventListener("change", () => {
      applyPreset();
      redraw();
    });
    // A stamp change makes any loaded or typed result stale.
    $("p-result").addEventListener("change", () => ($("p-profit").value = ""));
    $("load-pick").addEventListener("click", loadPick);
    $("load-week").addEventListener("click", loadWeek);
    $("dl-png").addEventListener("click", downloadPng);
    $("dl-svg").addEventListener("click", downloadSvg);
    draw();
  });
})();
