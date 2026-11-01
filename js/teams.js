/*
  teams.js — team logos everywhere on the site.

  Teams.logo(team, size) -> HTML string   (also available as teamLogo(team, size))
    size 64 for tables and lists, 128 for pick cards and pick pages.
    <span class="team-logo"><img src="/media/team-logos/{league}/{abbr}-{size}.webp" ...></span>
    The span is the small ivory circle that keeps dark logos visible on emerald.

  If a logo file fails to load, the image is swapped for a badge with the
  team's abbreviation on its primary colour, at exactly the same size, so the
  layout never shifts.

  Adding a league later (NCAA, EPL, UFC): drop /media/team-logos/{league}/ in
  and seed its teams. No code change needed here.

  Team logos are for identifying teams on the website only. Never use them in
  the Sharksheet logo, merch, ads or social templates.
*/
(function () {
  "use strict";

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  /** Black or ivory text, whichever reads better on the team colour. */
  function textOn(hex) {
    const n = parseInt(String(hex).replace("#", ""), 16);
    if (Number.isNaN(n)) return "#F6F0E1";
    const lin = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return L > 0.4 ? "#111111" : "#F6F0E1";
  }

  function logo(team, size = 64, extraClass = "") {
    const cls = "team-logo" + (size <= 64 ? " team-logo--sm" : "") + (extraClass ? " " + extraClass : "");
    if (!team) return '<span class="' + cls + ' team-logo--empty" aria-hidden="true"></span>';
    const src = "/media/team-logos/" + team.league + "/" + team.abbreviation + "-" + size + ".webp";
    return (
      '<span class="' + cls + '" data-abbr="' + esc(team.abbreviation.toUpperCase()) +
      '" data-color="' + esc(team.primary_color || "#134A38") + '">' +
      '<img src="' + src + '" loading="lazy" decoding="async" width="' + size + '" height="' + size +
      '" alt="' + esc(team.name) + '"></span>'
    );
  }

  /** Swap a broken logo for the abbreviation badge. */
  function fallback(img) {
    const wrap = img.closest(".team-logo");
    if (!wrap || wrap.classList.contains("team-logo--fallback")) return;
    const color = wrap.dataset.color || "#134A38";
    wrap.classList.add("team-logo--fallback");
    wrap.style.background = color;
    wrap.style.color = textOn(color);
    wrap.setAttribute("role", "img");
    wrap.setAttribute("aria-label", img.alt);
    wrap.textContent = wrap.dataset.abbr || "?";
  }

  // Image errors don't bubble, but they can be caught on the way down (capture).
  document.addEventListener(
    "error",
    (e) => {
      const t = e.target;
      if (t && t.tagName === "IMG" && t.parentElement && t.parentElement.classList.contains("team-logo")) fallback(t);
    },
    true
  );

  window.Teams = { logo, textOn, esc };
  window.teamLogo = logo; // the name used in the build spec
})();
