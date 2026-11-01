/*
  chips.js — puts the content-type chip badges into the page as inline SVG,
  so the rim label renders in Oswald (an SVG shown with <img> can't load web fonts).

  Usage in HTML:
    <span class="chip" data-chip="parlay"></span>
    <span class="chip chip--sm" data-chip="sharp"></span>   (small chips render as a plain <img>)
  Kinds: parlay, sharp, prop, arb, straight (files in /brand/badges/).

  The <span> keeps its size classes; the SVG fills it.
*/
(function () {
  const KINDS = ["parlay", "sharp", "prop", "arb", "straight", "ev", "steam"];
  const cache = {}; // kind -> Promise<string> of the SVG source
  let uid = 0; // makes every inlined copy's ids unique

  function load(kind) {
    if (!cache[kind]) {
      cache[kind] = fetch("/brand/badges/" + kind + ".svg").then((r) => {
        if (!r.ok) throw new Error("chip " + kind + " " + r.status);
        return r.text();
      });
    }
    return cache[kind];
  }

  async function render(el) {
    const kind = el.dataset.chip;
    if (!KINDS.includes(kind)) return;
    // Small chips (tables, lists): the rim label is too small to read, so a plain
    // image is enough and much cheaper to lay out than inline SVG with curved text.
    if (el.classList.contains("chip--sm")) {
      el.innerHTML = '<img src="/brand/badges/' + kind + '.svg" alt="' + (el.hasAttribute("data-decorative") ? "" : kind + " pick") + '" width="36" height="36" decoding="async">';
      return;
    }
    try {
      const src = await load(kind);
      uid += 1;
      // Rename ids (title + label path) so two copies on one page never clash.
      el.innerHTML = src.replaceAll("chip-" + kind + "-", "chip-" + kind + "-" + uid + "-");
      const svg = el.querySelector("svg");
      svg.setAttribute("width", "100%");
      svg.setAttribute("height", "100%");
      // A chip next to its written label is decoration; set data-decorative to hide it from screen readers.
      if (el.hasAttribute("data-decorative")) svg.setAttribute("aria-hidden", "true");
    } catch (err) {
      // Fall back to the plain image so something still shows.
      el.innerHTML = '<img src="/brand/badges/' + kind + '.svg" alt="" width="100%" height="100%">';
    }
  }

  function renderAll(root) {
    (root || document).querySelectorAll("[data-chip]").forEach(render);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => renderAll());
  } else {
    renderAll();
  }

  window.Chips = { renderAll };
})();
