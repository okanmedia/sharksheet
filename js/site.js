/*
  site.js — runs on every page (after places.js):
    1. Where you are: your choice, else your connection's region (Netlify), else unknown.
    2. Age gate: a modal on first visit (21+ US, 19+ most of Canada, 18+ AB/QC/MB);
       asks again if you move somewhere stricter.
    3. Footer: the age rule and helpline for where you are, and a location picker.
    4. Cookie banner and settings (nothing non-essential is used today).

  Everything the site stores on a device is listed in STORAGE below. The Cookie
  Policy page renders that list, so add new storage there first.

  window.Site:
    place()                 current place object, or null if unknown
    setPlace(code)          choose a place ("CA-ON"); "" clears it
    onPlace(fn)             call fn(place) now and whenever it changes
    whenAgeConfirmed(fn)    run fn once the visitor has passed the age gate
    consent()               { analytics, marketing } or null if not chosen yet
    saveConsent(choice)     store { analytics, marketing } (marketing forced off with Global Privacy Control)
    STORAGE                 the storage list
*/
(function () {
  "use strict";

  const P = window.Places;
  const KEYS = {
    place: "sharksheet:place",
    age: "sharksheet:age",
    consent: "sharksheet:consent",
    lastSeen: "sharksheet:lastSeenGraded",
  };

  const STORAGE = [
    { name: KEYS.place, kind: "localStorage", category: "necessary", duration: "Until you clear it",
      purpose: "The state or province you chose (or that we detected), so we show the right age rule, helpline and only sportsbooks licensed there." },
    { name: KEYS.age, kind: "localStorage", category: "necessary", duration: "Until you clear it",
      purpose: "That you confirmed you're of legal betting age where you are (the age, not your birth date)." },
    { name: KEYS.consent, kind: "localStorage", category: "necessary", duration: "Until you clear it",
      purpose: "Your cookie choices, so we don't ask on every visit." },
    { name: KEYS.lastSeen, kind: "localStorage", category: "necessary", duration: "Until you clear it",
      purpose: "The newest graded pick you've seen on the record, so we can celebrate wins since your last visit." },
    { name: "sharksheet:mybooks", kind: "localStorage", category: "necessary", duration: "Until you clear it",
      purpose: "The sportsbooks you told us you use, so odds can show the best price among them. Only set if you choose books." },
    { name: "sharksheet:slip", kind: "sessionStorage", category: "necessary", duration: "Until you close the tab",
      purpose: "The bets on your bet slip while you move between pages." },
    { name: "sb-…-auth-token", kind: "localStorage", category: "necessary", duration: "Until you sign out",
      purpose: "Keeps you signed in to the bet tracker (set by our database provider, Supabase). Only if you sign in." },
  ];
  const CATEGORIES = {
    necessary: { label: "Strictly necessary", description: "Needed for the site to work and to meet our legal obligations (location-based licensing, age confirmation, sign-in, your privacy choices). Always on." },
    analytics: { label: "Analytics", description: "Would help us understand how the site is used, in aggregate. We don't use any analytics today; this stays off unless you turn it on." },
    marketing: { label: "Marketing", description: "Would let us and sportsbook partners measure referrals. We don't use any today; this stays off unless you turn it on, and is always off when your browser sends a Global Privacy Control signal." },
  };
  const CONSENT_VERSION = 1;

  // ---------- Storage helpers (private mode / blocked storage must never break the page) ----------
  function read(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || "null");
    } catch (e) {
      return null;
    }
  }
  function write(key, value) {
    try {
      if (value == null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* storage blocked: the choice lasts for this page only */
    }
  }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const tel = (n) => "tel:" + String(n).replace(/[^0-9A-Z]/gi, "");

  // ---------- 1. Where you are ----------
  let current = null; // { code, source: "chosen" | "geo" }
  let country = null; // from geolocation when the region is unknown (sets the age rule)
  const listeners = [];

  function place() {
    return current ? P.get(current.code) || null : null;
  }

  function setPlace(code, source = "chosen") {
    const p = P.get(code);
    current = p ? { code: p.code, source } : null;
    write(KEYS.place, current);
    listeners.forEach((fn) => fn(place()));
    checkAge();
  }

  function onPlace(fn) {
    listeners.push(fn);
    fn(place());
  }

  // A saved place is known immediately, so other scripts never see "unknown" by mistake.
  const saved = read(KEYS.place);
  if (saved && P.get(saved.code)) current = { code: P.get(saved.code).code, source: saved.source || "chosen" };

  async function detect() {
    if (current) return;
    try {
      // Netlify tells this function the visitor's country and state/province (see netlify/functions/where.mjs).
      const res = await fetch("/api/where", { headers: { Accept: "application/json" } });
      if (!res.ok) return;
      const geo = await res.json();
      country = geo.country === "US" || geo.country === "CA" ? geo.country : null;
      const p = P.fromGeo(geo.country, geo.region);
      if (p) current = { code: p.code, source: "geo" };
    } catch (e) {
      /* offline or local preview: location stays unknown until chosen */
    }
  }

  /** <select> of every state and province, grouped by country. */
  function placeSelect(id, selected) {
    const group = (c, label) =>
      '<optgroup label="' + label + '">' +
      P.ALL.filter((p) => p.country === c)
        .map((p) => '<option value="' + p.code + '"' + (p.code === selected ? " selected" : "") + ">" + esc(p.name) + "</option>")
        .join("") +
      "</optgroup>";
    return '<select class="select" id="' + id + '"><option value="">Choose…</option>' + group("US", "United States") + group("CA", "Canada") + "</select>";
  }

  // ---------- 2. Age gate ----------
  let ageWaiters = [];

  function requiredAge() {
    const p = place();
    return P.minAge(p && p.code, country);
  }

  function ageOk() {
    const confirmed = Number(read(KEYS.age));
    return Number.isFinite(confirmed) && confirmed >= requiredAge();
  }

  function whenAgeConfirmed(fn) {
    if (ageOk()) fn();
    else ageWaiters.push(fn);
  }

  let gate = null;
  function checkAge() {
    if (ageOk()) {
      if (gate && gate.open) gate.close();
      ageWaiters.splice(0).forEach((fn) => fn());
      return;
    }
    showGate();
  }

  function showGate() {
    const p = place();
    const age = requiredAge();
    const line = p
      ? "Sports betting in " + esc(p.name) + " is " + age + "+. "
      : "Sports betting is 21+ in most US states and 18+ or 19+ in Canada. ";
    if (!gate) {
      gate = document.createElement("dialog");
      gate.className = "age-gate";
      gate.setAttribute("aria-labelledby", "age-h");
      gate.addEventListener("cancel", (e) => e.preventDefault()); // Escape can't skip it
      document.body.appendChild(gate);
    }
    gate.innerHTML =
      '<div class="age-gate__head"><h2 id="age-h">Are you ' + age + " or older?</h2></div>" +
      '<div class="age-gate__body">' +
      '<p class="muted">' + line + "Sharksheet shares picks and odds tools for entertainment. It is not a sportsbook and doesn't take bets.</p>" +
      '<div class="field"><label for="age-place">I\'m in</label>' + placeSelect("age-place", p && p.code) + "</div>" +
      '<div class="age-gate__actions">' +
      '<button class="btn btn--primary" type="button" data-age-yes>Yes, I\'m ' + age + "+</button>" +
      '<button class="btn btn--ghost" type="button" data-age-no>No</button>' +
      "</div>" +
      '<p class="age-gate__help num">Gambling problem? Call <a href="' + tel(P.helpline(p && p.code)) + '">' + esc(P.helpline(p && p.code)) + "</a></p>" +
      "</div>";
    gate.querySelector("#age-place").addEventListener("change", (e) => setPlace(e.target.value));
    gate.querySelector("[data-age-yes]").addEventListener("click", () => {
      write(KEYS.age, age);
      checkAge();
      maybeBanner();
    });
    gate.querySelector("[data-age-no]").addEventListener("click", () => {
      gate.querySelector(".age-gate__body").innerHTML =
        "<p>Sorry, you must be " + age + "+ to use Sharksheet. If gambling is causing problems for you or someone you know, call " +
        '<a href="' + tel(P.helpline(p && p.code)) + '"><strong>' + esc(P.helpline(p && p.code)) + "</strong></a>.</p>";
      gate.querySelector("h2").textContent = "Sorry";
    });
    if (!gate.open) gate.showModal();
  }

  // ---------- 3. Footer: age rule, helpline, location ----------
  function renderFooter(p) {
    const el = document.querySelector("[data-rg-line]");
    if (!el) return;
    const help = P.helpline(p && p.code);
    el.innerHTML =
      "For entertainment and informational purposes only. Sharksheet does not accept bets. " +
      (p ? p.minAge + "+ in " + esc(p.name) + ". " : "21+ in most US states (19+ in most of Canada). ") +
      'Gambling problem? Call <a href="' + tel(help) + '">' + esc(help) + "</a>" +
      (p ? "." : " (US) or your provincial helpline.") +
      ' <a href="/responsible-gambling/">Responsible gambling</a>';
    const slot = document.querySelector("[data-place-picker]");
    if (slot && !slot.querySelector("select")) {
      slot.innerHTML = '<label for="footer-place">Your location</label>' + placeSelect("footer-place", p && p.code);
      slot.querySelector("select").addEventListener("change", (e) => setPlace(e.target.value));
    } else if (slot) {
      slot.querySelector("select").value = p ? p.code : "";
    }
  }

  // ---------- 4. Cookies ----------
  function consent() {
    const c = read(KEYS.consent);
    return c && c.v === CONSENT_VERSION ? { analytics: Boolean(c.analytics), marketing: Boolean(c.marketing) } : null;
  }
  const gpc = () => navigator.globalPrivacyControl === true;

  function saveConsent(choice) {
    write(KEYS.consent, { v: CONSENT_VERSION, analytics: Boolean(choice.analytics), marketing: Boolean(choice.marketing) && !gpc(), at: new Date().toISOString() });
    const banner = document.querySelector(".cookie-banner");
    if (banner) banner.remove();
  }

  function maybeBanner() {
    if (consent() || !ageOk() || document.querySelector(".cookie-banner")) return;
    const b = document.createElement("section");
    b.className = "cookie-banner";
    b.setAttribute("aria-labelledby", "cookie-h");
    b.innerHTML =
      '<div class="container cookie-banner__inner"><div>' +
      '<h2 id="cookie-h">Cookies and your privacy</h2>' +
      '<p class="muted">We only store what the site needs: your location, your age confirmation, these choices, and your sign-in if you use the tracker. With your OK we may later add analytics or marketing; none are active today.' +
      (gpc() ? " Your browser's Global Privacy Control is on, so marketing stays off." : "") +
      ' See our <a href="/cookies/">Cookie Policy</a> and <a href="/privacy/">Privacy Policy</a>.</p></div>' +
      '<div class="cookie-banner__actions">' +
      '<button class="btn btn--ghost" type="button" data-c="necessary">Necessary only</button>' +
      '<button class="btn btn--primary" type="button" data-c="all">Accept all</button>' +
      '<a class="btn btn--ghost" href="/cookies/#settings">Choose</a></div></div>';
    b.addEventListener("click", (e) => {
      const which = e.target.getAttribute && e.target.getAttribute("data-c");
      if (which) saveConsent(which === "all" ? { analytics: true, marketing: true } : { analytics: false, marketing: false });
    });
    document.body.appendChild(b);
  }

  /** The Cookie Policy page: settings form + the storage tables (from STORAGE). */
  function renderCookiePage() {
    const settings = document.getElementById("cookie-settings");
    if (settings) {
      const c = consent() || { analytics: false, marketing: false };
      settings.innerHTML =
        '<label class="check"><input type="checkbox" checked disabled> <span><strong>Strictly necessary</strong> (always on)</span></label>' +
        '<label class="check"><input type="checkbox" name="analytics"' + (c.analytics ? " checked" : "") + "> <span><strong>Analytics</strong></span></label>" +
        '<label class="check"><input type="checkbox" name="marketing"' + (c.marketing && !gpc() ? " checked" : "") + (gpc() ? " disabled" : "") + "> <span><strong>Marketing</strong>" + (gpc() ? " (off: your browser sends Global Privacy Control)" : "") + "</span></label>" +
        '<div><button class="btn btn--primary" type="submit">Save my choices</button></div><p class="status-msg" role="status"></p>';
      settings.addEventListener("submit", (e) => {
        e.preventDefault();
        saveConsent({ analytics: settings.analytics.checked, marketing: settings.marketing.checked });
        settings.querySelector(".status-msg").textContent = "Saved.";
      });
    }
    const tables = document.getElementById("storage-tables");
    if (tables) {
      tables.innerHTML = Object.entries(CATEGORIES)
        .map(([cat, info]) => {
          const rows = STORAGE.filter((s) => s.category === cat);
          return (
            "<h3>" + info.label + "</h3><p>" + info.description + "</p>" +
            (rows.length
              ? '<div class="table-wrap"><table class="table"><thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Purpose</th><th scope="col">Kept for</th></tr></thead><tbody>' +
                rows.map((r) => '<tr><th scope="row" class="num">' + esc(r.name) + "</th><td>" + r.kind + "</td><td>" + esc(r.purpose) + "</td><td>" + r.duration + "</td></tr>").join("") +
                "</tbody></table></div>"
              : '<p class="muted">None in use.</p>')
          );
        })
        .join("");
    }
  }

  // ---------- 5. Phone tab bar ----------
  const TABS = [
    ["/", "Home", ["/"], "M4 11l8-7 8 7v9h-5v-6H9v6H4z"],
    ["/odds/", "Odds", ["/odds/", "/game/", "/ev/", "/markets/"], "M4 20V10M10 20V4M16 20v-8M22 20H2"],
    ["/record/", "Record", ["/record/", "/pick/"], "M5 4h14v16H5zM9 9h6M9 13h6M9 17h3"],
    ["/tracker/", "Tracker", ["/tracker/"], "M4 18l5-6 4 4 7-9M15 7h5v5"],
    ["/tools/", "Tools", ["/tools/"], "M5 3h14v18H5zM8 7h8M8 11h2M12 11h2M8 15h2M12 15h2M16 11v6"],
  ];
  function tabBar() {
    if (document.querySelector(".tabbar")) return;
    const path = location.pathname;
    const nav = document.createElement("nav");
    nav.className = "tabbar";
    nav.setAttribute("aria-label", "Main");
    nav.innerHTML = TABS.map(([href, label, prefixes, icon]) => {
      const current = prefixes.some((p) => (p === "/" ? path === "/" || path === "/index.html" : path.startsWith(p)));
      return '<a href="' + href + '"' + (current ? ' aria-current="page"' : "") + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icon + '"/></svg><span>' + label + "</span></a>";
    }).join("");
    document.body.appendChild(nav);
    document.documentElement.classList.add("has-tabbar");
  }

  window.Site = { place, setPlace, onPlace, whenAgeConfirmed, consent, saveConsent, STORAGE, KEYS };

  document.addEventListener("DOMContentLoaded", async () => {
    tabBar();
    // Ask straight away with what we know; if the connection's location arrives, the gate updates.
    checkAge();
    renderCookiePage();
    const before = current;
    await detect();
    if (current) write(KEYS.place, current);
    // A location found from the connection arrives after other scripts may have drawn: tell them.
    if (current !== before) listeners.forEach((fn) => fn(place()));
    // The connection may have told us the country (even without a province): re-check the age rule.
    checkAge();
    // The footer's location menu (64 places) isn't urgent: build it when the browser is idle.
    (window.requestIdleCallback || ((f) => setTimeout(f, 300)))(() => onPlace(renderFooter));
    maybeBanner();
  });
})();
