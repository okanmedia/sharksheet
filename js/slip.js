/*
  slip.js — the bet slip on odds pages (and the tracker, which reads it).
  Needs: odds.js, teams.js (for escaping). Nothing is ever sent to a sportsbook:
  the slip shows what a bet pays and can be saved to your own bet tracker.

  Add a price with any button that has data-slip-leg='{"id":..., "label":..., ...}':
    { id, eventId, game, label, market, outcome, line, price, book, bookName, league }
  Same id again replaces the old leg (e.g. a better price for the same side).

  window.Slip: legs(), add(leg), remove(id), clear(), open()
  Stored in sessionStorage "sharksheet:slip" (listed in the Cookie Policy).
*/
(function () {
  "use strict";

  const KEY = "sharksheet:slip";
  const MAX = 10;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let stake = 10;

  function legs() {
    try {
      const v = JSON.parse(sessionStorage.getItem(KEY) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }
  function save(list) {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(list));
    } catch (e) {
      /* storage blocked: the slip lasts for this page only */
    }
    render();
  }

  function add(leg) {
    const list = legs().filter((l) => l.id !== leg.id && l.eventId + l.market !== leg.eventId + leg.market);
    if (list.length >= MAX) return announce("Your slip is full (" + MAX + " picks).");
    list.push(leg);
    save(list);
    announce(leg.label + " " + window.Odds.formatAmerican(leg.price) + " added to your slip.");
    pulse();
  }
  const remove = (id) => save(legs().filter((l) => l.id !== id));
  const clear = () => save([]);

  // ---------- UI ----------
  let button, panel, live;

  function build() {
    live = document.createElement("p");
    live.className = "visually-hidden";
    live.setAttribute("aria-live", "polite");
    button = document.createElement("button");
    button.type = "button";
    button.className = "slip-button btn btn--primary";
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", open);
    panel = document.createElement("dialog");
    panel.className = "slip";
    panel.setAttribute("aria-labelledby", "slip-h");
    panel.addEventListener("click", (e) => {
      if (e.target === panel) panel.close(); // tap outside closes
      const rm = e.target.closest("[data-slip-remove]");
      if (rm) remove(rm.dataset.slipRemove);
      if (e.target.closest("[data-slip-close]")) panel.close();
      if (e.target.closest("[data-slip-clear]")) clear();
    });
    panel.addEventListener("input", (e) => {
      if (e.target.name === "stake") {
        stake = e.target.value;
        renderTotals();
      }
    });
    document.body.append(live, button, panel);
  }

  function open() {
    render();
    if (!panel.open) panel.showModal();
  }

  function announce(msg) {
    if (live) live.textContent = msg;
  }

  function pulse() {
    button.classList.remove("slip-button--pulse");
    void button.offsetWidth; // restart the animation
    button.classList.add("slip-button--pulse");
  }

  function totals(list) {
    let s;
    try {
      s = window.Odds.parseStake(stake);
    } catch (e) {
      return '<p class="field-error">' + esc(e.message) + "</p>";
    }
    const money = (n) => window.Odds.formatMoney(n);
    if (list.length === 1) {
      const d = window.Odds.americanToDecimal(list[0].price);
      return "<p>" + money(s) + " pays <strong class=\"num slip__pays\">" + money(s * d) + "</strong> (profit " + money(s * (d - 1)) + ")</p>";
    }
    const p = window.Odds.parlay(list.map((l) => l.price), s);
    const books = new Set(list.map((l) => l.book));
    const sameGame = new Set(list.map((l) => l.eventId)).size < list.length;
    return (
      "<p>" + list.length + "-leg parlay at <strong class=\"num\">" + esc(window.Odds.formatAmerican(p.american)) + "</strong>: " +
      money(s) + " pays <strong class=\"num slip__pays\">" + money(p.payout) + "</strong></p>" +
      (books.size > 1 ? '<p class="muted slip__note">These prices are at different sportsbooks. A parlay has to be placed at one book, so its real price may be lower.</p>' : "") +
      (sameGame ? '<p class="muted slip__note">Two picks from the same game: most books only allow that as a same-game parlay, priced differently.</p>' : "")
    );
  }

  function renderTotals() {
    const el = panel && panel.querySelector(".slip__totals");
    if (el) el.innerHTML = totals(legs());
  }

  function render() {
    if (!button) return;
    const list = legs();
    button.hidden = list.length === 0;
    button.textContent = "Bet slip · " + list.length;
    if (!panel) return;
    panel.innerHTML =
      '<div class="slip__head"><h2 id="slip-h">Bet slip</h2><button class="icon-btn" type="button" data-slip-close aria-label="Close the bet slip">×</button></div>' +
      (list.length
        ? '<ul class="slip__legs">' +
          list.map((l) =>
            '<li><div><strong>' + esc(l.label) + '</strong> <span class="num">' + esc(window.Odds.formatAmerican(l.price)) + "</span><br>" +
            '<span class="muted">' + esc(l.game) + " · " + esc(l.bookName) + "</span></div>" +
            '<button class="icon-btn" type="button" data-slip-remove="' + esc(l.id) + '" aria-label="Remove ' + esc(l.label) + '">×</button></li>').join("") +
          "</ul>" +
          '<div class="field"><label for="slip-stake">Stake ($)</label><input class="input num" id="slip-stake" name="stake" inputmode="decimal" autocomplete="off" value="' + esc(stake) + '"></div>' +
          '<div class="slip__totals" aria-live="polite">' + totals(list) + "</div>" +
          '<div class="tool__actions"><a class="btn btn--primary" href="/tracker/?from=slip">Save to my tracker</a>' +
          '<button class="btn btn--ghost" type="button" data-slip-clear>Clear</button></div>' +
          '<p class="muted slip__note">Sharksheet doesn\'t take bets. Place your bet at the sportsbook, then track it here.</p>'
        : '<p class="muted">Your slip is empty. Tap a price on any odds page to add it.</p>');
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-slip-leg]");
    if (!btn) return;
    e.preventDefault();
    try {
      add(JSON.parse(btn.dataset.slipLeg));
    } catch (err) {
      console.error(err);
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    build();
    render();
  });

  window.Slip = { legs, add, remove, clear, open };
})();
