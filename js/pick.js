/*
  pick.js — one pick as a shareable playing card (/pick/42, or /pick/?id=42 locally).

  A winning pick gets the brass PAID stamp ~400 ms after the card appears,
  with money rain at the same moment. A losing pick shows BUST straight away.
*/
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => window.Ledger.esc(s);
  const STAMP_DELAY_MS = 400;

  function pickId() {
    const fromPath = location.pathname.match(/^\/pick\/(\d+)\/?$/);
    if (fromPath) return fromPath[1];
    const fromQuery = new URLSearchParams(location.search).get("id");
    return fromQuery && /^\d+$/.test(fromQuery) ? fromQuery : null;
  }

  // Full timestamp with seconds: this is the receipt.
  const exactFmt = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "long",
  });

  function fail(message) {
    const card = $("pick-card");
    card.removeAttribute("aria-busy");
    card.innerHTML = '<div class="pick-card__face"><p>' + esc(message) + '</p><a href="/record/">See every pick</a></div>';
    $("share-btn").hidden = true;
  }

  function facts(p) {
    const list = [
      ["Pick", "#" + p.id],
      ["Result", window.Ledger.STATUS_LABEL[p.status]],
      ["Posted", exactFmt.format(new Date(p.created_at))],
      ["Game start", exactFmt.format(new Date(p.event_start))],
    ];
    if (p.result_detail && p.status !== "pending") {
      const isScore = p.result_detail.startsWith("Final: ");
      list.push([isScore ? "Final score" : "Detail", p.result_detail.replace(/^Final: /, "")]);
    }
    if (p.graded_at) list.push(["Graded", exactFmt.format(new Date(p.graded_at))]);
    if (p.grade_override_reason && p.status !== "pending") list.push(["Grading note", p.grade_override_reason]);
    if (p.note) list.push(["Why", p.note]);
    const dl = $("pick-facts");
    dl.innerHTML = list.map(([k, v]) => "<div><dt>" + esc(k) + "</dt><dd>" + esc(v) + "</dd></div>").join("");
    dl.hidden = false;
  }

  function setupShare(p) {
    const btn = $("share-btn");
    const url = location.origin + window.Ledger.pickUrl(p.id);
    const text = p.selection + " " + window.Odds.formatAmerican(p.odds_american) + " on Sharksheet";
    btn.addEventListener("click", async () => {
      if (navigator.share) {
        try {
          await navigator.share({ title: text, url });
          return;
        } catch (e) {
          if (e && e.name === "AbortError") return; // they closed the share sheet
        }
      }
      try {
        await navigator.clipboard.writeText(url);
        btn.textContent = "Link copied";
        setTimeout(() => (btn.textContent = "Share this pick"), 2000);
      } catch (e) {
        prompt("Copy this link:", url);
      }
    });
  }

  async function init() {
    const id = pickId();
    if (!id) return fail("That pick link looks wrong.");
    if (!window.DB.configured()) return fail("Picks aren't connected yet. (Developer: fill in js/config.js.)");

    let p, legs, teams;
    try {
      [p, teams] = await Promise.all([window.DB.pick(id), window.DB.teams()]);
      if (!p) return fail("We couldn't find pick #" + id + ".");
      legs = p.market === "parlay" ? (await window.DB.legs([p.id])).get(p.id) || [] : [];
    } catch (err) {
      console.error(err);
      return fail("This pick couldn't load. Please refresh in a moment.");
    }

    const title = p.selection + " " + window.Odds.formatAmerican(p.odds_american);
    document.title = title + " · Sharksheet";
    $("pick-title").textContent = title;
    $("pick-label").textContent = "Pick #" + p.id;

    const card = $("pick-card");
    card.removeAttribute("aria-busy");
    card.setAttribute("aria-label", title + ", " + window.Ledger.STATUS_LABEL[p.status].toLowerCase());
    card.innerHTML = window.Ledger.card(p, legs, teams);
    window.Chips.renderAll(card);
    facts(p);
    setupShare(p);
    // "Tail this pick": log it in your own tracker. Only until the game starts.
    if (new Date(p.event_start) > new Date()) {
      const tail = $("tail-btn");
      tail.href = "/tracker/?tail=" + p.id;
      tail.hidden = false;
      $("share-btn").className = "btn btn--ghost";
    }

    if (p.status === "loss") {
      card.insertAdjacentHTML("beforeend", window.Ledger.stamp("loss"));
    } else if (p.status === "win") {
      // Stamp and rain land together, ~400 ms after the card (a little later
      // only if the page is still loading).
      setTimeout(() => {
        window.Ledger.whenRainReady(() => {
          card.insertAdjacentHTML("beforeend", window.Ledger.stamp("win"));
          card.lastElementChild.classList.add("stamp--animate");
          if (window.MoneyRain) window.MoneyRain.play({ force: true });
        });
      }, STAMP_DELAY_MS);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
