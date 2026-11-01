/*
  ledger.js — shared pieces for /record, /pick/:id and /admin.
  Needs: odds.js, teams.js (and chips.js to draw the chip badges).

  window.Ledger:
    LEAGUES                       league -> { label, sport, start } ("tip", "puck drop", ...)
    CONTENT_TYPES                 the 5 chip kinds with labels
    when(date)                    "Tue, Nov 3 · 7:30 PM EST" in the visitor's time zone
    leadTime(pick)                "5h before tip"
    matchup(pick, teams, size)    away logo + "Away at Home" + home logo (HTML)
    result(status)                W / L / P / V dot (HTML)
    profitText(pick)              "+1.85u", "-1.00u", "—" for pending
    card(pick, legs, teams)       the playing-card pick card (HTML) without the stamp
    stamp(status)                 PAID / BUST stamp (HTML) or ""
    pickUrl(id)                   "/pick/42"
    whenRainReady(fn)             run fn once money rain can play without being cut off
*/
(function () {
  "use strict";

  const esc = (s) => window.Teams.esc(s == null ? "" : s);

  const LEAGUES = {
    nfl: { label: "NFL", sport: "football", start: "kickoff" },
    nba: { label: "NBA", sport: "basketball", start: "tip" },
    mlb: { label: "MLB", sport: "baseball", start: "first pitch" },
    nhl: { label: "NHL", sport: "hockey", start: "puck drop" },
    mls: { label: "MLS", sport: "soccer", start: "kickoff" },
    ufc: { label: "UFC", sport: "mma", start: "the first bell" },
    boxing: { label: "Boxing", sport: "boxing", start: "the first bell" },
  };

  const CONTENT_TYPES = [
    { value: "straight", label: "Straight" },
    { value: "parlay", label: "Parlay" },
    { value: "prop", label: "Prop" },
    { value: "sharp", label: "Sharp" },
    { value: "arb", label: "Arb" },
  ];

  const STATUS_LABEL = { pending: "Pending", win: "Win", loss: "Loss", push: "Push", void: "Void", cashout: "Cashed out" };

  // Made on first use: setting up a time-zone formatter is slow, so pages that never show a time skip it.
  let whenFmt = null;

  function when(date) {
    // "Tue, Nov 3, 7:30 PM EST" -> "Tue, Nov 3 · 7:30 PM EST"
    whenFmt = whenFmt || new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
    return whenFmt.format(new Date(date)).replace(/, (\d{1,2}:\d{2})/, " · $1");
  }

  function leadTime(pick) {
    const mins = Math.round((new Date(pick.event_start) - new Date(pick.created_at)) / 60000);
    const word = (LEAGUES[pick.league] && LEAGUES[pick.league].start) || "start";
    let span;
    if (mins < 60) span = mins + "m";
    else if (mins < 48 * 60) span = Math.round(mins / 60) + "h";
    else span = Math.round(mins / 1440) + "d";
    return span + " before " + word;
  }

  function leagueLabel(league) {
    return (LEAGUES[league] && LEAGUES[league].label) || String(league || "").toUpperCase();
  }

  function teamName(team) {
    return team ? team.short_name : "";
  }

  function matchup(pick, teams, size = 64) {
    const away = teams.get(pick.away_team_id);
    const home = teams.get(pick.home_team_id);
    if (!away && !home) return '<span class="matchup">' + esc(pick.event_name) + "</span>";
    return (
      '<span class="matchup">' +
      window.Teams.logo(away, size) +
      '<span class="matchup__names">' + esc(teamName(away)) + ' <span class="at">at</span> ' + esc(teamName(home)) + "</span>" +
      window.Teams.logo(home, size) +
      "</span>"
    );
  }

  function result(status) {
    const letter = { win: "W", loss: "L", push: "P", void: "V", cashout: "C" }[status];
    if (!letter) return '<span class="result result--pending" title="Pending">·</span>';
    const cls = status === "cashout" ? "push" : status; // cash-outs use the neutral push colour
    return '<span class="result result--' + cls + '" title="' + STATUS_LABEL[status] + '">' + letter + "</span>";
  }

  function profitText(pick) {
    if (pick.status === "pending") return "—";
    return window.Odds.formatUnits(Number(pick.profit_units));
  }

  function profitClass(pick) {
    const n = Number(pick.profit_units);
    return n > 0 ? "profit-up" : n < 0 ? "profit-down" : "";
  }

  function stamp(status) {
    if (status === "win") return '<span class="stamp stamp--paid" aria-label="Result: paid">Paid</span>';
    if (status === "loss") return '<span class="stamp stamp--bust" aria-label="Result: bust">Bust</span>';
    return "";
  }

  // The suit mark in the card corners (spade).
  const SUIT =
    '<svg viewBox="0 0 24 24"><path d="M12 2C9 6 3 9.5 3 14a4.5 4.5 0 0 0 7.6 3.3L9.5 22h5l-1.1-4.7A4.5 4.5 0 0 0 21 14c0-4.5-6-8-9-12z" /></svg>';

  function card(pick, legs, teams) {
    const decimal = window.Odds.americanToDecimal(pick.odds_american);
    const isParlay = pick.market === "parlay";
    const legsHtml = isParlay && legs && legs.length
      ? '<ol class="pick-card__legs">' +
        legs
          .map(
            (l) =>
              "<li>" + result(l.status) +
              '<span><strong>' + esc(l.selection) + "</strong> " +
              '<span class="num">' + window.Odds.formatAmerican(l.odds_american) + "</span><br>" +
              '<span class="muted">' + esc(leagueLabel(l.league)) + " · " + esc(l.event_name) + "</span></span></li>"
          )
          .join("") +
        "</ol>"
      : "";

    return (
      '<div class="pick-card__face">' +
      '<span class="pick-card__corner pick-card__corner--tl" aria-hidden="true">A' + SUIT + "</span>" +
      '<span class="pick-card__corner pick-card__corner--br" aria-hidden="true">A' + SUIT + "</span>" +
      '<span class="chip chip--lg" data-chip="' + esc(pick.content_type) + '"></span>' +
      '<p class="label">' + esc(isParlay ? legs.length + "-leg parlay" : leagueLabel(pick.league)) + " · " + esc(when(pick.event_start)) + "</p>" +
      (isParlay ? "" : '<div class="pick-card__teams">' + matchup(pick, teams, 128) + "</div>") +
      '<div class="rule pick-card__rule"><span></span></div>' +
      '<p class="pick-card__selection">' + esc(pick.selection) + "</p>" +
      '<p class="pick-card__odds">' + window.Odds.formatAmerican(pick.odds_american) +
      (pick.book ? " <small>best payout at " + esc(pick.book) + "</small>" : "") + "</p>" +
      legsHtml +
      "<div>" +
      '<p class="muted">A $100 bet pays</p>' +
      '<p class="pick-card__payout">' + esc(window.Odds.formatMoney(100 * decimal).replace(".00", "")) + "</p>" +
      "</div>" +
      '<p class="pick-card__meta">' +
      '<span class="num">' + Number(pick.units) + "u</span>" +
      '<span class="num ' + profitClass(pick) + '">' + profitText(pick) + "</span>" +
      "<span>Posted " + esc(when(pick.created_at)) + " · " + esc(leadTime(pick)) + "</span>" +
      "</p>" +
      "</div>"
    );
  }

  /**
   * Run fn once money-rain.js has warmed its video. money-rain.js preloads the
   * clip when the page goes idle after load, and that preload restarts the
   * video, so a rain started earlier would be cut off. Idle callbacks run in
   * the order they're queued, so ours runs after its preload. (money-rain.js
   * itself is left exactly as supplied.)
   */
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1600)); // money-rain.js falls back to 1500 ms
  let rainReady = false;
  const waiting = [];
  function markReady() {
    rainReady = true;
    waiting.splice(0).forEach((f) => f());
  }
  // money-rain.js queues its preload from its own "load" handler. Waiting one more
  // tick after load puts our idle callback behind it, whichever script loaded first.
  const queue = () => setTimeout(() => idle(markReady), 0);
  if (document.readyState === "complete") queue();
  else window.addEventListener("load", queue, { once: true });

  function whenRainReady(fn) {
    // Never celebrate behind the age gate: wait until the visitor has confirmed their age.
    const go = () => (rainReady ? fn() : waiting.push(fn));
    if (window.Site) window.Site.whenAgeConfirmed(go);
    else go();
  }

  function pickUrl(id) {
    return "/pick/" + encodeURIComponent(id);
  }

  window.Ledger = {
    LEAGUES, CONTENT_TYPES, STATUS_LABEL, esc, when, leadTime, leagueLabel, matchup, result,
    profitText, profitClass, stamp, card, pickUrl, whenRainReady,
  };
})();
