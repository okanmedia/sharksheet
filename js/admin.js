/*
  admin.js — /admin: sign in, post picks, grade pending picks, link team names.

  Security lives in the database (Row Level Security + triggers), not here:
  a non-admin who opens this page can't post or grade anything even if they
  edit this script. This page only makes the admin's job quick.

  Selections are written in a fixed format so the auto-grader can read them:
    moneyline  "Lakers ML"
    spread     "Lakers -3.5"   (0 is written "Lakers PK")
    total      "Over 6.5" / "Under 6.5"
    prop       free text (always graded by hand)
  Keep this in sync with netlify/functions/lib/grade.mjs.
*/
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => window.Ledger.esc(s);
  // Leagues come from the teams table, so seeding a new league (NCAA, EPL...) is all it takes.
  // The four main leagues are listed first.
  function leagueList() {
    const main = Object.keys(window.Ledger.LEAGUES);
    const all = [...new Set([...teams.values()].map((t) => t.league))];
    return main.filter((l) => all.includes(l)).concat(all.filter((l) => !main.includes(l)).sort());
  }
  let sb = null;
  let teams = null; // Map id -> team
  let legBoxes = [];
  let singleBox = null;
  let uid = 0;

  // ---------- Small helpers ----------
  function msg(el, text, isError) {
    el.textContent = text || "";
    el.classList.toggle("status-msg--error", Boolean(isError));
  }

  function teamsIn(league) {
    return [...teams.values()].filter((t) => t.league === league).sort((a, b) => a.name.localeCompare(b.name));
  }

  function formatLine(n) {
    if (n === 0) return "PK";
    return (n > 0 ? "+" : "") + n;
  }

  /** "+150" / "-110" / "150" -> integer American odds, or throws a friendly error. */
  function readOdds(value) {
    const n = Math.round(window.Odds.parseAmerican(String(value).replace("−", "-")));
    return n;
  }

  // ---------- One game: league, teams, start, bet, selection ----------
  // Used once for single picks and once per parlay leg.
  function eventBox(isLeg) {
    const id = "ev" + ++uid;
    const el = document.createElement("div");
    el.className = isLeg ? "leg-box" : "admin-grid";
    el.innerHTML =
      (isLeg
        ? '<div class="leg-box__head"><p class="label">Leg</p><button class="btn btn--ghost" type="button" data-remove>Remove</button></div>'
        : "") +
      '<div class="tool__row">' +
      '<div class="field"><label for="' + id + '-league">League</label><select class="select" id="' + id + '-league">' +
      leagueList().map((l) => '<option value="' + esc(l) + '">' + esc(window.Ledger.leagueLabel(l)) + "</option>").join("") +
      '<option value="other">Other</option></select></div>' +
      '<div class="field"><label for="' + id + '-start">Game starts</label><input class="input" type="datetime-local" id="' + id + '-start"></div>' +
      (isLeg
        ? '<div class="field"><label for="' + id + '-market">Bet</label><select class="select" id="' + id + '-market">' +
          '<option value="moneyline">Moneyline</option><option value="spread">Spread</option>' +
          '<option value="total">Total</option><option value="prop">Prop</option></select></div>'
        : "") +
      "</div>" +
      // Teams (the four main leagues)
      '<div class="tool__row" data-teams>' +
      '<div class="field"><label for="' + id + '-away">Away team</label><div class="team-pick"><span data-logo="away"></span><select class="select" id="' + id + '-away"></select></div></div>' +
      '<div class="field"><label for="' + id + '-home">Home team</label><div class="team-pick"><span data-logo="home"></span><select class="select" id="' + id + '-home"></select></div></div>' +
      '<div class="field" data-tsport hidden><label for="' + id + '-tsport">Sport</label><input class="input" id="' + id + '-tsport" placeholder="soccer"></div>' +
      "</div>" +
      // Other leagues: typed by hand, always graded by hand
      '<div class="tool__row" data-other hidden>' +
      '<div class="field"><label for="' + id + '-sport">Sport</label><input class="input" id="' + id + '-sport" placeholder="soccer"></div>' +
      '<div class="field"><label for="' + id + '-lg">League code</label><input class="input" id="' + id + '-lg" placeholder="epl"></div>' +
      '<div class="field"><label for="' + id + '-event">Event</label><input class="input" id="' + id + '-event" placeholder="Arsenal at Chelsea"></div>' +
      "</div>" +
      // The selection
      '<div class="tool__row">' +
      '<div class="field" data-side><label for="' + id + '-side">Side</label><select class="select" id="' + id + '-side"></select></div>' +
      '<div class="field" data-line><label for="' + id + '-line">Line</label><input class="input num" id="' + id + '-line" inputmode="text" autocomplete="off" placeholder="-3.5"></div>' +
      '<div class="field" data-prop hidden><label for="' + id + '-prop">Selection</label><input class="input" id="' + id + '-prop" autocomplete="off" placeholder="LeBron James over 24.5 points"></div>' +
      (isLeg ? '<div class="field"><label for="' + id + '-odds">Leg odds</label><input class="input num" id="' + id + '-odds" inputmode="text" autocomplete="off" placeholder="-110"></div>' : "") +
      "</div>" +
      '<details><summary class="muted">Provider event ID (optional)</summary>' +
      '<div class="field"><label for="' + id + '-ext">Event ID from the odds provider</label><input class="input" id="' + id + '-ext" autocomplete="off"></div></details>';

    const f = (s) => el.querySelector("#" + id + "-" + s);
    let market = isLeg ? "moneyline" : $("post-market").value;

    function fillTeams() {
      const league = f("league").value;
      const isOther = league === "other";
      el.querySelector("[data-teams]").hidden = isOther;
      el.querySelector("[data-other]").hidden = !isOther;
      el.querySelector("[data-tsport]").hidden = isOther || Boolean(window.Ledger.LEAGUES[league]);
      if (!isOther) {
        const opts = '<option value="">Choose…</option>' +
          teamsIn(league).map((t) => '<option value="' + t.id + '">' + esc(t.name) + "</option>").join("");
        f("away").innerHTML = opts;
        f("home").innerHTML = opts;
      }
      refresh();
    }

    function refresh() {
      const league = f("league").value;
      const isOther = league === "other";
      const away = teams.get(Number(f("away").value));
      const home = teams.get(Number(f("home").value));
      el.querySelector('[data-logo="away"]').innerHTML = away ? window.Teams.logo(away, 64) : "";
      el.querySelector('[data-logo="home"]').innerHTML = home ? window.Teams.logo(home, 64) : "";

      // Props and other leagues use free text. Moneyline/spread pick a team; totals pick over/under.
      const freeText = market === "prop" || isOther;
      el.querySelector("[data-prop]").hidden = !freeText;
      el.querySelector("[data-side]").hidden = freeText;
      el.querySelector("[data-line]").hidden = freeText || market === "moneyline";
      const side = f("side");
      const prev = side.value;
      if (market === "total") {
        side.innerHTML = '<option value="over">Over</option><option value="under">Under</option>';
      } else {
        side.innerHTML =
          '<option value="away">' + esc(away ? away.short_name : "Away team") + "</option>" +
          '<option value="home">' + esc(home ? home.short_name : "Home team") + "</option>" +
          // Soccer moneylines have a draw.
          (market === "moneyline" && league === "mls" ? '<option value="draw">Draw</option>' : "");
      }
      if ([...side.options].some((o) => o.value === prev)) side.value = prev;
      f("line").placeholder = market === "total" ? "6.5" : "-3.5";
      updatePreview();
    }

    function setMarket(m) {
      market = m;
      refresh();
    }

    /** Validated values for this game, or { errors }. */
    function read() {
      const errors = [];
      const league = f("league").value;
      const isOther = league === "other";
      const startValue = f("start").value;
      const start = startValue ? new Date(startValue) : null;
      if (!start || Number.isNaN(start.getTime())) errors.push("Enter when the game starts.");
      else if (start <= new Date()) errors.push("That game has already started. Picks must be posted before the start.");

      const data = {
        event_start: start && !Number.isNaN(start.getTime()) ? start.toISOString() : null,
        market,
        external_event_id: f("ext").value.trim() || null,
        home_team_id: null,
        away_team_id: null,
      };

      if (isOther) {
        data.sport = f("sport").value.trim().toLowerCase();
        data.league = f("lg").value.trim().toLowerCase();
        data.event_name = f("event").value.trim();
        if (!data.sport || !data.league || !data.event_name) errors.push("Fill in sport, league code and event.");
      } else {
        const away = teams.get(Number(f("away").value));
        const home = teams.get(Number(f("home").value));
        if (!away || !home) errors.push("Choose both teams.");
        else if (away.id === home.id) errors.push("Away and home can't be the same team.");
        const known = window.Ledger.LEAGUES[league];
        data.sport = known ? known.sport : f("tsport").value.trim().toLowerCase();
        if (!data.sport) errors.push("Enter the sport for " + league.toUpperCase() + ".");
        data.league = league;
        if (away && home) {
          data.away_team_id = away.id;
          data.home_team_id = home.id;
          data.event_name = away.short_name + " at " + home.short_name;
        }
      }

      // Build the selection in the grader's format.
      if (market === "prop" || isOther) {
        data.selection = f("prop").value.trim();
        if (!data.selection) errors.push("Write the selection.");
      } else if (data.home_team_id) {
        const team = teams.get(f("side").value === "home" ? data.home_team_id : data.away_team_id);
        const lineText = f("line").value.trim().replace("−", "-");
        const line = Number(lineText);
        const halfSteps = Number.isFinite(line) && Math.abs(line * 2 - Math.round(line * 2)) < 1e-9;
        if (market === "moneyline") {
          data.selection = f("side").value === "draw" ? "Draw" : team.short_name + " ML";
        } else if (market === "spread") {
          if (!lineText || !halfSteps) errors.push("Enter the spread in half points, like -3.5 or +7.");
          else data.selection = team.short_name + " " + formatLine(line);
        } else if (market === "total") {
          if (!lineText || !halfSteps || line <= 0) errors.push("Enter the total in half points, like 6.5.");
          else data.selection = (f("side").value === "over" ? "Over " : "Under ") + line;
        }
      }

      if (isLeg) {
        try {
          data.odds_american = readOdds(f("odds").value);
        } catch (e) {
          errors.push("Leg odds: " + e.message);
        }
      }
      return errors.length ? { errors } : { data };
    }

    f("league").addEventListener("change", fillTeams);
    el.addEventListener("change", (e) => {
      if (isLeg && e.target === f("market")) market = f("market").value;
      if (e.target !== f("league")) refresh();
    });
    el.addEventListener("input", updatePreview);
    fillTeams();
    return { el, read, setMarket };
  }

  // ---------- Post form ----------
  function typeValue() {
    const checked = document.querySelector('input[name="post-type"]:checked');
    return checked ? checked.value : "straight";
  }

  function isParlay() {
    return $("post-market").value === "parlay";
  }

  function addLeg() {
    const box = eventBox(true);
    legBoxes.push(box);
    $("legs").appendChild(box.el);
    box.el.querySelector("[data-remove]").addEventListener("click", () => {
      legBoxes = legBoxes.filter((b) => b !== box);
      box.el.remove();
      numberLegs();
      updatePreview();
    });
    numberLegs();
  }

  function numberLegs() {
    legBoxes.forEach((b, i) => (b.el.querySelector(".label").textContent = "Leg " + (i + 1)));
  }

  /** Read the whole form: { pick, legs } or { errors }. */
  function readPost() {
    const errors = [];
    const pick = { content_type: typeValue(), book: $("post-book").value.trim() || null, note: $("post-note").value.trim() || null };
    const units = Number($("post-units").value);
    if (!(units > 0 && units <= 100)) errors.push("Units must be between 0 and 100.");
    pick.units = units;
    let legs = [];

    if (isParlay()) {
      pick.market = "parlay";
      pick.content_type = "parlay";
      if (legBoxes.length < 2) errors.push("A parlay needs at least 2 legs.");
      legBoxes.forEach((b, i) => {
        const r = b.read();
        if (r.errors) r.errors.forEach((e) => errors.push("Leg " + (i + 1) + ": " + e));
        else legs.push(r.data);
      });
      if (!errors.length) {
        const sports = new Set(legs.map((l) => l.sport));
        const leagues = new Set(legs.map((l) => l.league));
        pick.sport = sports.size === 1 ? legs[0].sport : "multi";
        pick.league = leagues.size === 1 ? legs[0].league : "multi";
        pick.event_name = legs.length + "-leg parlay";
        pick.selection = legs.map((l) => l.selection).join(" + ");
        // Default: the multiplied leg odds. Type the book's price if it differs (boosts, same-game parlays).
        const typed = $("post-odds").value.trim();
        try {
          pick.odds_american = typed ? readOdds(typed) : Math.round(window.Odds.parlay(legs.map((l) => l.odds_american), 100).american);
        } catch (e) {
          errors.push("Odds: " + e.message);
        }
      }
    } else {
      const r = singleBox.read();
      if (r.errors) errors.push(...r.errors);
      else Object.assign(pick, r.data);
      try {
        pick.odds_american = readOdds($("post-odds").value);
      } catch (e) {
        errors.push("Odds: " + e.message);
      }
      if (pick.market === "parlay") errors.push("Choose a bet type.");
    }
    return errors.length ? { errors } : { pick, legs };
  }

  function updatePreview() {
    if (!singleBox) return; // still building the form
    const r = readPost();
    const hint = $("parlay-odds-hint");
    hint.hidden = !isParlay();
    if (isParlay()) {
      const legOdds = legBoxes.map((b) => b.read()).filter((x) => x.data).map((x) => x.data.odds_american);
      hint.textContent = legOdds.length >= 2
        ? "Multiplied leg odds: " + window.Odds.formatAmerican(window.Odds.parlay(legOdds, 100).american) + ". Leave Odds empty to use this, or type the book's price."
        : "Add each leg's odds; the combined price is worked out for you.";
    }
    $("post-preview").textContent = r.pick
      ? r.pick.selection + "  " + window.Odds.formatAmerican(r.pick.odds_american) + "  " + r.pick.units + "u"
      : "";
  }

  function setupPostForm() {
    // Chip choice (radio buttons styled as a segmented control)
    $("post-type").innerHTML = window.Ledger.CONTENT_TYPES.map(
      (t, i) =>
        '<input type="radio" name="post-type" id="pt-' + t.value + '" value="' + t.value + '"' + (i === 0 ? " checked" : "") + ">" +
        '<label for="pt-' + t.value + '">' + t.label + "</label>"
    ).join("");

    singleBox = eventBox(false);
    $("single-box").appendChild(singleBox.el);

    $("post-market").addEventListener("change", () => {
      const parlay = isParlay();
      $("single-box").hidden = parlay;
      $("parlay-box").hidden = !parlay;
      $("post-odds").placeholder = parlay ? "auto" : "-110";
      if (parlay) {
        $("pt-parlay").checked = true;
        while (legBoxes.length < 2) addLeg();
      } else {
        singleBox.setMarket($("post-market").value);
      }
      updatePreview();
    });
    $("add-leg").addEventListener("click", addLeg);
    $("post-form").addEventListener("input", updatePreview);
    $("post-form").addEventListener("change", updatePreview);

    $("post-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const out = $("post-msg");
      const r = readPost();
      if (r.errors) return msg(out, r.errors.join(" "), true);
      const sure = confirm(
        "Post this pick?\n\n" + r.pick.selection + "  " + window.Odds.formatAmerican(r.pick.odds_american) + "  " + r.pick.units +
        "u\n\nIt can't be edited or deleted afterwards."
      );
      if (!sure) return;
      const btn = e.submitter;
      btn.disabled = true;
      msg(out, "Posting…");
      try {
        const posted = await window.DB.run(sb.rpc("post_pick", { pick: r.pick, legs: r.legs }));
        const url = window.Ledger.pickUrl(posted.id);
        out.innerHTML = 'Posted. <a href="' + url + '">View pick #' + posted.id + "</a>";
        out.classList.remove("status-msg--error");
        $("post-odds").value = "";
        $("post-note").value = "";
        loadPending();
      } catch (err) {
        msg(out, "Not posted: " + (err.message || err), true);
      } finally {
        btn.disabled = false;
      }
    });
  }

  // ---------- Pending picks + manual grading ----------
  /** What the parlay's result should be from its legs (same rule as the auto-grader). */
  function parlayFromLegs(legs) {
    if (legs.some((l) => l.status === "loss")) return "loss";
    if (legs.some((l) => l.status === "pending")) return null;
    if (legs.some((l) => l.status === "win")) return "win";
    return legs.every((l) => l.status === "void") ? "void" : "push";
  }

  function gradeForm(table, row, suggested) {
    const id = table + "-" + row.id;
    const started = new Date(row.event_start) <= new Date();
    if (!started) return '<p class="muted">Grading opens when the game starts.</p>';
    return (
      '<form class="grade-form" novalidate data-table="' + table + '" data-id="' + row.id + '">' +
      '<div class="field"><label for="g-' + id + '-s">Result</label><select class="select" id="g-' + id + '-s" name="status">' +
      ["win", "loss", "push", "void"].map((s) => '<option value="' + s + '"' + (s === suggested ? " selected" : "") + ">" + window.Ledger.STATUS_LABEL[s] + "</option>").join("") +
      "</select></div>" +
      '<div class="field"><label for="g-' + id + '-d">Final (optional)</label><input class="input" id="g-' + id + '-d" name="detail" placeholder="Lakers 112, Celtics 104"></div>' +
      '<div class="field"><label for="g-' + id + '-r">Reason (required)</label><input class="input" id="g-' + id + '-r" name="reason" required placeholder="Prop result from box score"></div>' +
      '<button class="btn btn--primary" type="submit">Save grade</button>' +
      '<p class="status-msg" aria-live="polite"></p>' +
      "</form>"
    );
  }

  function pendingItem(p, legs) {
    const flag = p.result_detail ? '<p class="flag">⚑ ' + esc(p.result_detail) + "</p>" : "";
    const head =
      '<div class="pick-cell"><span class="chip chip--sm" data-chip="' + esc(p.content_type) + '"></span><div>' +
      '<a href="' + window.Ledger.pickUrl(p.id) + '"><strong>#' + p.id + " " + esc(p.selection) + "</strong></a> " +
      '<span class="num">' + window.Odds.formatAmerican(p.odds_american) + " · " + Number(p.units) + "u</span><br>" +
      '<span class="muted">' + (p.market === "parlay" ? esc(p.event_name) : window.Ledger.matchup(p, teams, 64)) +
      " · " + esc(window.Ledger.when(p.event_start)) + "</span></div></div>";

    let legsHtml = "";
    if (p.market === "parlay") {
      legsHtml = legs
        .map((l) =>
          '<div class="leg-box"><p>' + window.Ledger.result(l.status) + " <strong>Leg " + l.leg_number + ":</strong> " +
          esc(l.selection) + ' <span class="num">' + window.Odds.formatAmerican(l.odds_american) + "</span> · " +
          esc(l.event_name) + " · " + esc(window.Ledger.when(l.event_start)) + "</p>" +
          (l.result_detail ? '<p class="flag">⚑ ' + esc(l.result_detail) + "</p>" : "") +
          (l.status === "pending" ? gradeForm("parlay_legs", l, null) : "") +
          "</div>"
        )
        .join("");
    }
    const suggested = p.market === "parlay" ? parlayFromLegs(legs) : null;
    const parlayNote = p.market === "parlay"
      ? '<p class="muted">' + (suggested ? "From its legs, this parlay is a " + window.Ledger.STATUS_LABEL[suggested].toLowerCase() + ". The auto-grader will settle it on its next run, or grade it now." : "Grade the legs; the parlay settles once they're done.") + "</p>"
      : "";
    return (
      '<div class="pending-item card">' + head + flag + legsHtml + parlayNote +
      (p.market !== "parlay" || suggested ? gradeForm("picks", p, suggested) : "") +
      "</div>"
    );
  }

  async function loadPending() {
    const list = $("pending-list");
    try {
      const rows = await window.DB.run(sb.from("picks").select("*").eq("status", "pending").order("event_start"));
      const legs = await window.DB.legs(rows.filter((p) => p.market === "parlay").map((p) => p.id));
      list.innerHTML = rows.length
        ? rows.map((p) => pendingItem(p, legs.get(p.id) || [])).join("")
        : '<p class="muted">Nothing pending.</p>';
      window.Chips.renderAll(list);
    } catch (err) {
      list.innerHTML = '<p class="status-msg status-msg--error">Couldn\'t load pending picks: ' + esc(err.message) + "</p>";
    }
  }

  async function onGradeSubmit(e) {
    const form = e.target.closest(".grade-form");
    if (!form) return;
    e.preventDefault();
    const out = form.querySelector(".status-msg");
    const reason = form.reason.value.trim();
    if (!reason) return msg(out, "Add a reason. It's shown on the pick page.", true);
    const status = form.status.value;
    if (!confirm("Grade this " + window.Ledger.STATUS_LABEL[status].toLowerCase() + "?")) return;
    try {
      const updated = await window.DB.run(
        sb.from(form.dataset.table)
          .update({ status, result_detail: form.detail.value.trim() || null, grade_override_reason: reason })
          .eq("id", form.dataset.id)
          .eq("status", "pending") // never overwrite a grade someone else just saved
          .select("id")
      );
      if (!updated.length) return msg(out, "Already graded (refresh to see it).", true);
      loadPending();
    } catch (err) {
      msg(out, "Not saved: " + err.message, true);
    }
  }

  // ---------- Unmatched team names ----------
  /** The team whose name shares the most words with the unknown name, so linking is usually one click. */
  function bestGuess(name, pool) {
    const words = (s) => new Set(String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 1));
    const mine = words(name);
    let best = null;
    let bestScore = 0;
    for (const t of pool) {
      const theirs = words(t.name + " " + t.short_name + " " + t.abbreviation);
      const score = [...mine].filter((w) => theirs.has(w)).length;
      if (score > bestScore) [best, bestScore] = [t, score];
    }
    return best;
  }

  async function loadUnmatched() {
    const list = $("unmatched-list");
    try {
      const rows = await window.DB.run(sb.from("unmatched_team_names").select("*").order("last_seen", { ascending: false }));
      if (!rows.length) {
        list.innerHTML = '<p class="muted">Every name from the feed matched a team.</p>';
        return;
      }
      list.innerHTML = rows
        .map((r, i) => {
          const pool = teamsIn(r.league).length ? teamsIn(r.league) : [...teams.values()];
          const guess = bestGuess(r.name, pool);
          const options = pool
            .map((t) => '<option value="' + t.id + '"' + (guess && t.id === guess.id ? " selected" : "") + ">" +
              esc(t.name) + " (" + t.league.toUpperCase() + ")</option>")
            .join("");
          return (
            '<form class="grade-form unmatched-form" data-name="' + esc(r.name) + '" data-league="' + esc(r.league) + '">' +
            "<p><strong>" + esc(r.name) + '</strong><br><span class="muted">' + esc((r.league || "?").toUpperCase()) + " · " +
            esc(r.source) + " · seen " + r.seen_count + "×</span></p>" +
            '<div class="field"><label for="um-' + i + '">Is this team</label><select class="select" id="um-' + i + '" name="team">' + options + "</select></div>" +
            '<button class="btn btn--primary" type="submit">Link</button>' +
            '<button class="btn btn--ghost" type="button" data-dismiss>Dismiss</button>' +
            '<p class="status-msg" aria-live="polite"></p></form>'
          );
        })
        .join("");
    } catch (err) {
      list.innerHTML = '<p class="status-msg status-msg--error">Couldn\'t load unmatched names: ' + esc(err.message) + "</p>";
    }
  }

  async function onUnmatched(e) {
    const form = e.target.closest(".unmatched-form");
    if (!form) return;
    const out = form.querySelector(".status-msg");
    try {
      if (e.type === "submit") {
        e.preventDefault();
        await window.DB.run(sb.rpc("link_team_alias", { p_name: form.dataset.name, p_team_id: Number(form.team.value) }));
      } else if (e.target.matches("[data-dismiss]")) {
        await window.DB.run(
          sb.from("unmatched_team_names").delete().eq("name", form.dataset.name).eq("league", form.dataset.league)
        );
      } else {
        return;
      }
      loadUnmatched();
    } catch (err) {
      msg(out, err.message, true);
    }
  }

  // ---------- Sign in / out ----------
  async function show(session) {
    $("signin").hidden = true;
    $("not-admin").hidden = true;
    $("admin").hidden = true;
    if (!session) {
      $("signin").hidden = false;
      return;
    }
    const email = session.user.email;
    try {
      const profile = await window.DB.run(sb.from("profiles").select("is_admin").eq("id", session.user.id).maybeSingle());
      if (!profile || !profile.is_admin) {
        $("not-admin-email").textContent = email;
        $("not-admin").hidden = false;
        return;
      }
      teams = await window.DB.teams();
      $("admin-email").textContent = email;
      $("admin").hidden = false;
      if (!singleBox) setupPostForm();
      loadPending();
      loadUnmatched();
    } catch (err) {
      msg($("global-msg"), "Couldn't check your account: " + err.message, true);
    }
  }

  function init() {
    if (!window.DB.configured()) {
      msg($("global-msg"), "Not connected yet: fill in js/config.js with your Supabase URL and public key.", true);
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
      const email = $("signin-email").value.trim();
      const out = $("signin-msg");
      if (!email) return msg(out, "Enter your email.", true);
      msg(out, "Sending…");
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + "/admin/", shouldCreateUser: false } });
      msg(out, error ? "Couldn't send the link: " + error.message : "Check your email for the sign-in link.", Boolean(error));
    });
    document.querySelectorAll("[data-signout]").forEach((b) => b.addEventListener("click", () => sb.auth.signOut()));
    $("pending-list").addEventListener("submit", onGradeSubmit);
    $("unmatched-list").addEventListener("submit", onUnmatched);
    $("unmatched-list").addEventListener("click", onUnmatched);

    // Supabase calls this right away with the current session, then on every sign-in/out.
    // (Run our own queries outside the callback, as supabase-js recommends.)
    sb.auth.onAuthStateChange((_event, session) => setTimeout(() => show(session), 0));
  }

  document.addEventListener("DOMContentLoaded", init);
})();
