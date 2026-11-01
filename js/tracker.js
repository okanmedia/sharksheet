/*
  tracker.js — /tracker: each user's private bet tracker.

  - Sign in with an emailed magic link (no password).
  - Headline numbers come from bet_stats() and the breakdown from
    bet_stats_by() in the database, the same rules as summarize() in odds.js.
  - Row Level Security means a user can only ever read or change their own bets.
  - "Tail this pick" links arrive as /tracker/?tail=42 and pre-fill the form.
  - Money rain plays when a bet is settled as a win, or cashed out for a profit.
*/
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => window.Ledger.esc(s);
  const Odds = window.Odds;

  let sb = null;
  let user = null;
  let profile = { unit_size: 10, currency: "USD" };
  let bets = [];
  let tailPickId = null;
  let chart = null;
  let tailedPicks = new Map(); // pick id -> { home_team_id, away_team_id } for tailed bets
  let teams = new Map();

  // ---------- Formatting ----------
  function money(n) {
    return Odds.formatMoney(Number(n), profile.currency);
  }
  function signedMoney(n) {
    n = Number(n);
    return (n > 0.005 ? "+" : n < -0.005 ? "-" : "") + money(Math.abs(n));
  }
  function profitClass(n) {
    return n > 0.005 ? "profit-up" : n < -0.005 ? "profit-down" : "";
  }
  function units(n) {
    return Odds.formatUnits(Number(n) / Number(profile.unit_size));
  }
  function pct(n) {
    return n == null ? "—" : Odds.formatPercent(Number(n));
  }
  const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  function localInputValue(d) {
    // <input type="datetime-local"> wants local time without a zone: 2026-11-01T19:30
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  function msg(el, text, isError) {
    el.textContent = text || "";
    el.classList.toggle("status-msg--error", Boolean(isError));
  }
  function readOdds(value) {
    return Math.round(Odds.parseAmerican(String(value).replace("−", "-")));
  }

  // ---------- Loading + rendering ----------
  async function load() {
    const [rows, stats] = await Promise.all([
      window.DB.run(sb.from("bet_results").select("*").order("placed_at", { ascending: false }).limit(5000)),
      window.DB.run(sb.rpc("bet_stats", {})),
    ]);
    bets = rows;
    // Tailed bets show the pick's team logos (other bets are typed by hand and have no teams).
    const ids = [...new Set(bets.map((b) => b.source_pick_id).filter(Boolean))];
    if (ids.length) {
      const [picks, t] = await Promise.all([
        window.DB.run(sb.from("picks").select("id, home_team_id, away_team_id").in("id", ids)),
        window.DB.teams(),
      ]);
      tailedPicks = new Map(picks.map((p) => [p.id, p]));
      teams = t;
    }
    render(stats[0]);
    await renderBreakdown();
  }

  function render(s) {
    const has = bets.length > 0;
    $("empty").hidden = has;
    $("scoreboard").hidden = !has;
    $("perf-section").hidden = !bets.some((b) => b.status !== "pending");
    const open = bets.filter((b) => b.status === "pending");
    const settled = bets.filter((b) => b.status !== "pending");
    $("open-section").hidden = !open.length;
    $("history-section").hidden = !settled.length;
    $("open-list").innerHTML = open.map(betItem).join("");
    $("history-list").innerHTML = settled.map(betItem).join("");
    document.querySelectorAll("[data-currency]").forEach((el) => (el.textContent = profile.currency === "CAD" ? "CA$" : "$"));

    if (!has) return;
    $("st-record").textContent = s.wins + "-" + s.losses + "-" + s.pushes;
    $("st-record-note").textContent = "W-L-P" + (s.cashouts ? " · " + s.cashouts + " cashed out" : "") + (s.pending ? " · " + s.pending + " open" : "");
    $("st-profit").textContent = signedMoney(s.profit);
    $("st-profit").className = "stat__value " + profitClass(Number(s.profit));
    $("st-units").textContent = units(s.profit) + " at " + money(profile.unit_size) + "/unit";
    $("st-roi").textContent = s.roi == null ? "—" : (s.roi > 0 ? "+" : "") + pct(s.roi);
    $("st-winrate").textContent = pct(s.win_rate);
    renderChart(settled);
  }

  /** The event name, or the two team logos when the bet was tailed from a pick with teams. */
  function eventHtml(b) {
    const pick = tailedPicks.get(b.source_pick_id);
    if (pick && pick.home_team_id && pick.away_team_id) {
      return window.Ledger.matchup(Object.assign({ event_name: b.event_name }, pick), teams, 64);
    }
    return esc(b.event_name);
  }

  function betItem(b) {
    const tags = (b.tags || []).map((t) => '<span class="tag">' + esc(t) + "</span>").join(" ");
    const pending = b.status === "pending";
    const resultLine = pending
      ? "<span>" + money(b.stake) + " to win " + money(b.stake * (Odds.americanToDecimal(b.odds_american) - 1)) + "</span>"
      : window.Ledger.result(b.status) +
        ' <span class="num ' + profitClass(Number(b.profit)) + '">' + signedMoney(b.profit) + "</span>" +
        (b.status === "cashout" ? ' <span class="muted">cashed out ' + money(b.cashout_amount) + "</span>" : "");
    return (
      '<li class="bet card" data-id="' + b.id + '">' +
      '<div class="bet__top"><p class="bet__pick"><strong>' + esc(b.selection) + '</strong> <span class="num">' +
      Odds.formatAmerican(b.odds_american) + "</span></p>" +
      '<p class="bet__result">' + resultLine + "</p></div>" +
      '<p class="muted bet__meta">' +
      [eventHtml(b), b.book ? esc(b.book) : "", esc(dateFmt.format(new Date(b.placed_at))), b.source_pick_id ? '<a href="' + window.Ledger.pickUrl(b.source_pick_id) + '">Sharksheet pick #' + b.source_pick_id + "</a>" : ""]
        .filter(Boolean).join(" · ") +
      (tags ? " " + tags : "") + "</p>" +
      (b.notes ? '<p class="muted bet__meta">' + esc(b.notes) + "</p>" : "") +
      (pending ? settleForm(b) : '<button class="btn btn--ghost btn--small" type="button" data-edit>Change result</button><div data-edit-box hidden>' + settleForm(b) + "</div>") +
      "</li>"
    );
  }

  function settleForm(b) {
    const id = "st-" + b.id;
    const opts = [["win", "Win"], ["loss", "Loss"], ["push", "Push"], ["void", "Void"], ["cashout", "Cashed out"]];
    if (b.status !== "pending") opts.unshift(["pending", "Not settled"]);
    return (
      '<form class="grade-form settle-form" novalidate>' +
      '<div class="field"><label for="' + id + '-s">Result</label><select class="select" id="' + id + '-s" name="status">' +
      opts.map(([v, l]) => '<option value="' + v + '"' + (v === b.status ? " selected" : "") + ">" + l + "</option>").join("") +
      "</select></div>" +
      '<div class="field" data-cashout' + (b.status === "cashout" ? "" : " hidden") + '><label for="' + id + '-c">Cash-out amount</label>' +
      '<input class="input num" id="' + id + '-c" name="cashout" inputmode="decimal" autocomplete="off" value="' + (b.cashout_amount ?? "") + '"></div>' +
      '<button class="btn btn--primary" type="submit">' + (b.status === "pending" ? "Settle" : "Save") + "</button>" +
      '<button class="btn btn--ghost" type="button" data-delete>Delete</button>' +
      '<p class="status-msg" aria-live="polite"></p></form>'
    );
  }

  function renderChart(settled) {
    if (!window.Chart) return;
    const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const sorted = [...settled].sort((a, b) => new Date(a.settled_at) - new Date(b.settled_at));
    let total = 0;
    const points = [0].concat(sorted.map((b) => Math.round((total += Number(b.profit)) * 100) / 100));
    const labelFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
    const labels = ["Start"].concat(sorted.map((b) => labelFmt.format(new Date(b.settled_at))));
    window.Chart.defaults.color = css("--ivory-muted");
    window.Chart.defaults.font.family = css("--font-body");
    window.Chart.defaults.animation = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 400 };
    if (chart) chart.destroy();
    chart = new window.Chart($("chart-profit"), {
      type: "line",
      data: { labels, datasets: [{ data: points, borderColor: css("--brass"), backgroundColor: css("--brass"), borderWidth: 2, pointRadius: sorted.length > 40 ? 0 : 2, tension: 0.2 }] },
      options: {
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => signedMoney(c.parsed.y) } } },
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6 } }, y: { grid: { color: css("--emerald-high") }, ticks: { callback: (v) => signedMoney(v) } } },
      },
    });
    $("chart-profit").setAttribute("aria-label", "Profit over " + sorted.length + " settled bets, now " + signedMoney(total));
  }

  async function renderBreakdown() {
    const group = $("bd-group").value;
    $("bd-col").textContent = $("bd-group").selectedOptions[0].textContent;
    if (!bets.some((b) => b.status !== "pending")) return;
    const rows = await window.DB.run(sb.rpc("bet_stats_by", { p_group: group }));
    const label = (k) =>
      k === "(none)" ? "Not set" : group === "sport" || group === "market" ? k.charAt(0).toUpperCase() + k.slice(1) : k;
    $("bd-body").innerHTML = rows
      .map(
        (r) =>
          "<tr><td>" + esc(label(r.group_key)) + '</td><td class="num">' + r.wins + "-" + r.losses + "-" + r.pushes +
          '</td><td class="num ' + profitClass(Number(r.profit)) + '">' + signedMoney(r.profit) +
          '</td><td class="num">' + (r.roi == null ? "—" : pct(r.roi)) + "</td></tr>"
      )
      .join("");
  }

  // ---------- Add-bet form ----------
  function openAdd() {
    $("add-section").hidden = false;
    $("b-placed").value = $("b-placed").value || localInputValue(new Date());
    if (!$("b-stake").value) $("b-stake").value = Number(profile.unit_size);
    updatePreview();
    $("add-section").scrollIntoView({ behavior: "smooth", block: "start" });
    $("b-event").focus({ preventScroll: true });
  }

  function closeAdd() {
    $("bet-form").reset();
    $("b-legs").innerHTML = "";
    $("b-legs-box").hidden = true;
    $("b-cashout-field").hidden = true;
    setTail(null);
    $("add-section").hidden = true;
  }

  function addLegInput(value = "") {
    const n = $("b-legs").children.length + 1;
    const li = document.createElement("li");
    li.className = "leg";
    li.innerHTML =
      '<span class="leg__n">' + n + "</span>" +
      '<div class="field"><label class="visually-hidden" for="bl-' + n + '">Leg ' + n + ' odds</label>' +
      '<input class="input num" id="bl-' + n + '" inputmode="text" autocomplete="off" placeholder="-110" value="' + esc(value) + '"></div>' +
      '<button class="icon-btn" type="button" aria-label="Remove leg ' + n + '" data-remove-leg>×</button>';
    $("b-legs").appendChild(li);
  }

  function parlayFromLegs() {
    const odds = [...$("b-legs").querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean);
    if (odds.length < 2) return null;
    try {
      return Math.round(Odds.parlay(odds.map(readOdds), 100).american);
    } catch (e) {
      return null;
    }
  }

  /** The form as a bets row, or { errors }. */
  function readForm() {
    const errors = [];
    const market = $("b-market").value;
    const data = {
      market,
      sport: $("b-sport").value,
      event_name: $("b-event").value.trim(),
      selection: $("b-selection").value.trim(),
      book: $("b-book").value.trim() || null,
      status: $("b-status").value,
      tags: $("b-tags").value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10),
      notes: $("b-notes").value.trim() || null,
      source_pick_id: tailPickId,
    };
    if (!data.event_name) errors.push("Add the game or event.");
    if (!data.selection) errors.push("Add your pick.");
    const typed = $("b-odds").value.trim();
    try {
      if (typed) data.odds_american = readOdds(typed);
      else if (market === "parlay" && parlayFromLegs() != null) data.odds_american = parlayFromLegs();
      else throw new Odds.OddsError(market === "parlay" ? "Enter the parlay odds, or each leg's odds." : "Enter the odds, like -110 or +150.");
    } catch (e) {
      errors.push(e.message);
    }
    try {
      data.stake = Math.round(Odds.parseStake($("b-stake").value) * 100) / 100;
    } catch (e) {
      errors.push(e.message);
    }
    if (data.status === "cashout") {
      const c = Number($("b-cashout").value);
      if (!(c >= 0) || $("b-cashout").value.trim() === "") errors.push("Enter how much the cash-out paid.");
      data.cashout_amount = c;
    }
    const placed = $("b-placed").value ? new Date($("b-placed").value) : new Date();
    data.placed_at = Number.isNaN(placed.getTime()) ? new Date().toISOString() : placed.toISOString();
    return errors.length ? { errors } : { data };
  }

  function updatePreview() {
    const parlay = $("b-market").value === "parlay";
    $("b-legs-box").hidden = !parlay;
    if (parlay && !$("b-legs").children.length) {
      addLegInput();
      addLegInput();
    }
    const auto = parlay ? parlayFromLegs() : null;
    $("b-odds").placeholder = auto != null ? Odds.formatAmerican(auto) : parlay ? "auto" : "-110";
    $("b-cashout-field").hidden = $("b-status").value !== "cashout";
    const r = readForm();
    if (!r.data) return ($("b-preview").textContent = "");
    const decimal = Odds.americanToDecimal(r.data.odds_american);
    $("b-preview").textContent =
      money(r.data.stake) + " at " + Odds.formatAmerican(r.data.odds_american) + " pays " + money(r.data.stake * decimal) +
      " (profit " + money(r.data.stake * (decimal - 1)) + ", " + Odds.formatUnits(r.data.stake / profile.unit_size).replace("+", "") + " risked)";
  }

  async function saveBet(e) {
    e.preventDefault();
    const out = $("b-msg");
    const r = readForm();
    if (r.errors) return msg(out, r.errors.join(" "), true);
    const btn = e.submitter;
    btn.disabled = true;
    try {
      await window.DB.run(sb.from("bets").insert(r.data));
      msg(out, "");
      closeAdd();
      if (fromSlip) {
        fromSlip = false;
        if (window.Slip) window.Slip.clear();
        history.replaceState(null, "", location.pathname);
      }
      if (r.data.status === "win" || (r.data.status === "cashout" && r.data.cashout_amount > r.data.stake)) celebrate();
      await load();
      msg($("global-msg"), "Bet saved.");
    } catch (err) {
      msg(out, "Not saved: " + err.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Tail a Sharksheet pick ----------
  function setTail(pick) {
    tailPickId = pick ? pick.id : null;
    const banner = $("tail-banner");
    banner.hidden = !pick;
    if (pick) {
      banner.innerHTML =
        'Tailing <a href="' + window.Ledger.pickUrl(pick.id) + '">Sharksheet pick #' + pick.id + "</a>: " + esc(pick.selection) + " " +
        Odds.formatAmerican(pick.odds_american) + ". Change the odds if your book has a different price. " +
        '<button class="btn btn--ghost btn--small" type="button" id="untail">Don\'t link it</button>';
      $("untail").addEventListener("click", () => setTail(null));
    }
    if (!pick && new URLSearchParams(location.search).has("tail")) {
      history.replaceState(null, "", location.pathname); // so a refresh doesn't re-tail
    }
  }

  // ---------- From the bet slip (/tracker/?from=slip) ----------
  let fromSlip = false;

  function startSlip() {
    const list = window.Slip ? window.Slip.legs() : [];
    if (!list.length) return msg($("global-msg"), "Your bet slip is empty.", true);
    fromSlip = true;
    $("bet-form").reset();
    $("b-legs").innerHTML = "";
    const leagues = new Set(list.map((l) => l.league));
    const sportOf = (lg) => (window.Ledger.LEAGUES[lg] ? window.Ledger.LEAGUES[lg].sport : "other");
    $("b-sport").value = leagues.size === 1 ? sportOf(list[0].league) : "other";
    const books = new Set(list.map((l) => l.bookName));
    $("b-book").value = books.size === 1 ? list[0].bookName : "";
    if (list.length === 1) {
      const l = list[0];
      $("b-market").value = l.market;
      $("b-event").value = l.game;
      $("b-selection").value = l.label;
      $("b-odds").value = Odds.formatAmerican(l.price);
    } else {
      $("b-market").value = "parlay";
      $("b-event").value = list.length + "-leg parlay";
      $("b-selection").value = list.map((l) => l.label).join(" + ");
      list.forEach((l) => addLegInput(Odds.formatAmerican(l.price)));
      $("b-odds").value = ""; // worked out from the legs; type the book's price if it differs
    }
    $("b-stake").value = Number(profile.unit_size);
    openAdd();
    msg($("b-msg"), "Filled in from your bet slip. Check the odds match what you got at the sportsbook.");
  }

  async function startTail(id) {
    const pick = await window.DB.pick(id);
    if (!pick) return msg($("global-msg"), "We couldn't find Sharksheet pick #" + id + ".", true);
    $("bet-form").reset();
    $("b-market").value = pick.market;
    $("b-sport").value = [...$("b-sport").options].some((o) => o.value === pick.sport) ? pick.sport : "other";
    $("b-event").value = pick.event_name;
    $("b-selection").value = pick.selection;
    $("b-odds").value = Odds.formatAmerican(pick.odds_american);
    $("b-book").value = pick.book || "";
    $("b-stake").value = Math.round(Number(pick.units) * Number(profile.unit_size) * 100) / 100;
    $("b-tags").value = "sharksheet";
    setTail(pick);
    openAdd();
    if (new Date(pick.event_start) <= new Date()) {
      msg($("b-msg"), "Heads up: this game has already started. You can still log it if you bet it before the start.");
    }
  }

  // ---------- Settling, editing, deleting ----------
  function celebrate() {
    if (window.MoneyRain) window.Ledger.whenRainReady(() => window.MoneyRain.play());
  }

  async function onListSubmit(e) {
    const form = e.target.closest(".settle-form");
    if (!form) return;
    e.preventDefault();
    const out = form.querySelector(".status-msg");
    const id = Number(form.closest(".bet").dataset.id);
    const bet = bets.find((b) => b.id === id);
    const status = form.status.value;
    const update = { status, cashout_amount: null };
    if (status === "cashout") {
      const c = Number(form.cashout.value);
      if (form.cashout.value.trim() === "" || !(c >= 0)) return msg(out, "Enter how much the cash-out paid.", true);
      update.cashout_amount = Math.round(c * 100) / 100;
    }
    try {
      await window.DB.run(sb.from("bets").update(update).eq("id", id));
      const newWin = status === "win" && bet.status !== "win";
      const cashProfit = status === "cashout" && update.cashout_amount > Number(bet.stake);
      if (newWin || cashProfit) celebrate();
      await load();
    } catch (err) {
      msg(out, "Not saved: " + err.message, true);
    }
  }

  async function onListClick(e) {
    const item = e.target.closest(".bet");
    if (!item) return;
    if (e.target.matches("[data-edit]")) {
      const box = item.querySelector("[data-edit-box]");
      box.hidden = !box.hidden;
      return;
    }
    if (e.target.matches("[data-delete]")) {
      if (!confirm("Delete this bet? This can't be undone.")) return;
      try {
        await window.DB.run(sb.from("bets").delete().eq("id", Number(item.dataset.id)));
        await load();
      } catch (err) {
        msg(item.querySelector(".status-msg"), "Not deleted: " + err.message, true);
      }
    }
  }

  function onListChange(e) {
    if (e.target.name === "status") {
      e.target.form.querySelector("[data-cashout]").hidden = e.target.value !== "cashout";
    }
  }

  // ---------- CSV export ----------
  function csvCell(v) {
    if (v == null) return "";
    let s = Array.isArray(v) ? v.join("; ") : String(v);
    // Stop spreadsheet apps treating text as a formula (CSV injection); numbers are left alone.
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function exportCsv() {
    const cols = ["placed_at", "sport", "event_name", "market", "selection", "odds_american", "stake", "book", "status",
      "cashout_amount", "settled_at", "profit", "tags", "notes", "source_pick_id"];
    const lines = [cols.concat("currency").join(",")].concat(
      bets.map((b) => cols.map((c) => csvCell(b[c])).concat(profile.currency).join(","))
    );
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }); // BOM so Excel reads UTF-8
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "sharksheet-bets-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- Settings ----------
  async function saveSettings(e) {
    e.preventDefault();
    const out = $("s-msg");
    const unit = Number($("s-unit").value);
    if (!(unit > 0)) return msg(out, "1 unit must be more than 0.", true);
    try {
      await window.DB.run(
        sb.from("profiles").update({ unit_size: Math.round(unit * 100) / 100, currency: $("s-currency").value }).eq("id", user.id)
      );
      profile.unit_size = Math.round(unit * 100) / 100;
      profile.currency = $("s-currency").value;
      msg(out, "Saved.");
      await load();
    } catch (err) {
      msg(out, "Not saved: " + err.message, true);
    }
  }

  // ---------- Sign in / out ----------
  let shownFor; // the user id the page was last drawn for (token refreshes don't redraw)

  async function show(session) {
    const id = session ? session.user.id : null;
    if (id === shownFor) return;
    shownFor = id;
    user = session ? session.user : null;
    $("signin").hidden = Boolean(user);
    $("app").hidden = !user;
    const tail = new URLSearchParams(location.search).get("tail");
    if (!user) {
      if (tail) $("signin-h").textContent = "Sign in to tail Sharksheet pick #" + tail;
      return;
    }
    $("me-email").textContent = user.email;
    try {
      const p = await window.DB.run(sb.from("profiles").select("unit_size, currency").eq("id", user.id).maybeSingle());
      if (p) profile = { unit_size: Number(p.unit_size), currency: p.currency };
      $("s-unit").value = profile.unit_size;
      $("s-currency").value = profile.currency;
      await load();
      if (tail && /^\d+$/.test(tail)) await startTail(tail);
      else if (new URLSearchParams(location.search).get("from") === "slip") startSlip();
      if (window.OddsUI) window.OddsUI.booksControl($("my-books"), () => {}, { explain: true });
    } catch (err) {
      msg($("global-msg"), "Couldn't load your bets: " + err.message, true);
    }
  }

  function init() {
    if (!window.DB.configured()) {
      msg($("global-msg"), "The tracker isn't connected yet. (Developer: fill in js/config.js.)", true);
      return;
    }
    try {
      sb = window.DB.client();
    } catch (err) {
      msg($("global-msg"), err.message, true);
      return;
    }

    $("signin-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const out = $("signin-msg");
      const email = $("signin-email").value.trim();
      if (!/^\S+@\S+\.\S+$/.test(email)) return msg(out, "Enter your email address.", true);
      if (!$("signin-age").checked) return msg(out, "Please confirm you're of legal betting age.", true);
      msg(out, "Sending…");
      // Come back to this exact page (keeps ?tail=42).
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href } });
      msg(out, error ? "Couldn't send the link: " + error.message : "Check your email for the sign-in link.", Boolean(error));
    });
    $("sign-out").addEventListener("click", () => sb.auth.signOut());
    $("open-add").addEventListener("click", openAdd);
    $("empty-add").addEventListener("click", openAdd);
    $("b-cancel").addEventListener("click", closeAdd);
    $("b-add-leg").addEventListener("click", () => {
      addLegInput();
      updatePreview();
    });
    $("b-legs").addEventListener("click", (e) => {
      if (!e.target.matches("[data-remove-leg]")) return;
      e.target.closest("li").remove();
      [...$("b-legs").children].forEach((li, i) => (li.querySelector(".leg__n").textContent = i + 1));
      updatePreview();
    });
    $("bet-form").addEventListener("input", updatePreview);
    $("bet-form").addEventListener("change", updatePreview);
    $("bet-form").addEventListener("submit", saveBet);
    for (const list of [$("open-list"), $("history-list")]) {
      list.addEventListener("submit", onListSubmit);
      list.addEventListener("click", onListClick);
      list.addEventListener("change", onListChange);
    }
    $("bd-group").addEventListener("change", () => renderBreakdown().catch((err) => console.error(err)));
    $("export-csv").addEventListener("click", exportCsv);
    $("settings-form").addEventListener("submit", saveSettings);

    // Supabase calls this right away with the current session, then on every sign-in/out.
    sb.auth.onAuthStateChange((_event, session) => setTimeout(() => show(session), 0));
  }

  document.addEventListener("DOMContentLoaded", init);
})();
