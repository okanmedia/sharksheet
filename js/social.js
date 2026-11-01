/*
  social.js — social templates for /admin/social/.

  Each template is an SVG built from the form values. The same SVG is shown as
  the preview and exported as a PNG (drawn into a <canvas> in the browser; no
  libraries). Sizes: 1080×1350 (feed) and 1080×1920 (story / TikTok cover).

  Rules from the brand brief:
  - No team logos here: team names with a thin team-colour stripe instead.
  - Compliance line at the bottom in ivory muted.
  - Never promise wins: picks are picks, recaps show losses as plainly as wins.

  window.Social:
    render(kind, format, data) -> SVG string (preview; fonts come from the page)
    exportSvg(kind, format, data) -> standalone SVG string (fonts + logo embedded)
    toPng(svgString, width, height) -> Promise<Blob>
*/
(function () {
  "use strict";

  const W = 1080;
  const SIZES = { feed: 1350, story: 1920 };
  const COMPLIANCE = "21+. For entertainment only. Gambling problem? Call 1-800-GAMBLER.";
  const FONT_CSS =
    "https://fonts.googleapis.com/css2?family=Inter:wght@400;500&family=JetBrains+Mono:wght@600;700&family=Oswald:wght@600&family=Playfair+Display:wght@500;700&display=swap";
  const SPADE = "M12 2C9 6 3 9.5 3 14a4.5 4.5 0 0 0 7.6 3.3L9.5 22h5l-1.1-4.7A4.5 4.5 0 0 0 21 14c0-4.5-6-8-9-12z";

  const F = {
    display: "Playfair Display",
    label: "Oswald",
    body: "Inter",
    mono: "JetBrains Mono",
  };

  // Colours come from css/tokens.css so there's one source of truth.
  let C = null;
  function colours() {
    if (C) return C;
    const css = getComputedStyle(document.documentElement);
    const v = (n) => css.getPropertyValue(n).trim();
    C = {
      emerald: v("--emerald"), raised: v("--emerald-raised"), high: v("--emerald-high"),
      ivory: v("--ivory"), muted: v("--ivory-muted"), brass: v("--brass"), brassLight: v("--brass-light"),
      ink: v("--ink"), win: v("--win"), loss: v("--loss"), lossText: v("--loss-text"), push: v("--push"),
    };
    return C;
  }

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // ---------- Text measuring (fonts must be loaded first: see ready()) ----------
  const ctx = document.createElement("canvas").getContext("2d");
  function width(text, family, weight, size, spacing = 0) {
    ctx.font = weight + " " + size + 'px "' + family + '"';
    return ctx.measureText(text).width + spacing * size * Math.max(0, String(text).length - 1);
  }

  /** Wrap text into at most maxLines lines of maxWidth, shrinking from size to minSize until it fits. */
  function fit(text, family, weight, size, minSize, maxWidth, maxLines = 1) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    for (let s = size; s >= minSize; s -= 2) {
      const lines = [];
      let line = "";
      for (const w of words) {
        const next = line ? line + " " + w : w;
        if (width(next, family, weight, s) <= maxWidth || !line) line = next;
        else {
          lines.push(line);
          line = w;
        }
      }
      if (line) lines.push(line);
      if (lines.length <= maxLines && lines.every((l) => width(l, family, weight, s) <= maxWidth)) return { size: s, lines };
    }
    // Still too long at the smallest size: keep the first lines and trim the last.
    const s = minSize;
    const lines = [];
    let line = "";
    for (const w of words) {
      const next = line ? line + " " + w : w;
      if (width(next, family, weight, s) <= maxWidth || !line) line = next;
      else {
        lines.push(line);
        line = w;
      }
    }
    if (line) lines.push(line);
    const kept = lines.slice(0, maxLines);
    if (lines.length > maxLines) {
      let last = kept[maxLines - 1];
      while (last && width(last + "…", family, weight, s) > maxWidth) last = last.slice(0, -1);
      kept[maxLines - 1] = last + "…";
    }
    return { size: s, lines: kept };
  }

  // ---------- SVG pieces ----------
  function text(x, y, str, o) {
    const attrs = [
      'x="' + x + '"', 'y="' + y + '"',
      'font-family="' + o.family + '"', 'font-weight="' + (o.weight || 400) + '"', 'font-size="' + o.size + '"',
      'fill="' + (o.fill || colours().ivory) + '"',
    ];
    if (o.anchor) attrs.push('text-anchor="' + o.anchor + '"');
    if (o.spacing) attrs.push('letter-spacing="' + (o.spacing * o.size).toFixed(1) + '"');
    if (o.upper) str = String(str).toUpperCase();
    // Playfair's default old-style figures make "-110" read like "-11o" at headline sizes.
    if (o.family === F.display) attrs.push('style="font-variant-numeric: lining-nums"');
    return "<text " + attrs.join(" ") + ">" + esc(str) + "</text>";
  }

  /** Brass Oswald label, tracked and in capitals (the brand's small caps style). */
  function label(x, y, str, size = 30, fill, anchor) {
    return text(x, y, str, { family: F.label, weight: 600, size, fill: fill || colours().brass, spacing: 0.16, upper: true, anchor });
  }

  /** Background, faint rings (as in the X header), logo, top label and the footer. */
  function frame(H, topLabel, assets, body) {
    const c = colours();
    const story = H > 1500;
    const top = story ? 210 : 72;
    const rings = [300, 440, 580, 720]
      .map((r) => '<circle cx="' + (W + 60) + '" cy="' + (H - (story ? 520 : 180)) + '" r="' + r + '" fill="none" stroke="' + c.raised + '" stroke-width="36"/>')
      .join("");
    const footY = H - (story ? 330 : 64);
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '">' +
      (assets.fontCss ? "<style>" + assets.fontCss + "</style>" : "") +
      '<rect width="' + W + '" height="' + H + '" fill="' + c.emerald + '"/>' + rings +
      '<image href="' + assets.logo + '" x="72" y="' + top + '" width="240" height="70"/>' +
      label(W - 72, top + 48, topLabel, 32, c.brass, "end") +
      body(top + 130, footY - 110) +
      '<rect x="' + (W / 2 - 90) + '" y="' + (footY - 62) + '" width="180" height="3" fill="' + c.brass + '"/>' +
      text(W / 2, footY - 14, "SHARKSHEET.IO", { family: F.label, weight: 600, size: 34, spacing: 0.3, anchor: "middle" }) +
      text(W / 2, footY + 30, COMPLIANCE, { family: F.body, weight: 400, size: 24, fill: c.muted, anchor: "middle" }) +
      "</svg>"
    );
  }

  /** The chip badge SVG, inlined at (x, y) with size s. */
  function chip(assets, kind, x, y, s) {
    const src = assets.chips[kind];
    if (!src) return "";
    return src
      .replace(/<\?xml[^>]*>/, "")
      .replace(/chip-/g, "s" + x + y + "-chip-")
      .replace("<svg ", '<svg x="' + x + '" y="' + y + '" width="' + s + '" height="' + s + '" ');
  }

  /** PAID / BUST stamp, rotated like on the site. */
  function stamp(result, cx, cy, size = 120) {
    const c = colours();
    const isWin = result === "win";
    const word = isWin ? "PAID" : "BUST";
    const color = isWin ? c.brassLight : c.muted;
    const w = width(word, F.label, 600, size, 0.12) + size * 0.7;
    const h = size * 1.25;
    return (
      '<g transform="rotate(12 ' + cx + " " + cy + ')">' +
      '<rect x="' + (cx - w / 2) + '" y="' + (cy - h / 2) + '" width="' + w + '" height="' + h + '" rx="16" fill="' + c.emerald + '" fill-opacity="0.9" stroke="' + color + '" stroke-width="7"/>' +
      '<rect x="' + (cx - w / 2 + 13) + '" y="' + (cy - h / 2 + 13) + '" width="' + (w - 26) + '" height="' + (h - 26) + '" rx="9" fill="none" stroke="' + color + '" stroke-width="4"/>' +
      text(cx, cy + size * 0.36, word, { family: F.label, weight: 600, size, fill: color, spacing: 0.12, anchor: "middle" }) +
      "</g>"
    );
  }

  function corner(x, y, rotate) {
    const c = colours();
    return (
      '<g transform="translate(' + x + " " + y + ")" + (rotate ? " rotate(180)" : "") + '">' +
      text(0, 0, "A", { family: F.display, weight: 700, size: 52, fill: c.brass, anchor: "middle" }) +
      '<path d="' + SPADE + '" transform="translate(-14 10) scale(1.2)" fill="' + c.brass + '"/>' +
      "</g>"
    );
  }

  function resultDot(status, cx, cy, r = 24) {
    const c = colours();
    const fill = { win: c.win, loss: c.loss, push: c.push, void: c.push }[status] || c.high;
    const letter = { win: "W", loss: "L", push: "P", void: "V" }[status] || "·";
    return (
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + fill + '"/>' +
      text(cx, cy + r * 0.38, letter, { family: F.mono, weight: 700, size: r * 1.05, fill: status === "loss" ? c.ivory : c.ink, anchor: "middle" })
    );
  }

  const signed = (n, suffix) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(2) + suffix;

  // ---------- Template: pick card (single pick or parlay) ----------
  function pickCard(H, d, assets) {
    const c = colours();
    const story = H > 1500;
    const isParlay = d.legs && d.legs.length > 0;
    const top = d.headline || (d.result === "win" ? "Paid" : d.result === "loss" ? "Result" : isParlay ? "Parlay of the day" : "Pick of the day");

    return frame(H, top, assets, (y0, y1) => {
      const x = 72;
      const w = W - 144;
      const inner = w - 120;
      const parts = [];
      let y = 0; // relative to card top; the card is centred afterwards

      y += 56;
      parts.push(chip(assets, d.chip || (isParlay ? "parlay" : "straight"), W / 2 - (story ? 105 : 85), y, story ? 210 : 170));
      y += (story ? 210 : 170) + 62;
      parts.push(label(W / 2, y, d.meta || "", 30, c.muted, "middle"));
      y += 34;

      if (!isParlay) {
        // Teams: names with a thin stripe in each team's colour underneath.
        const away = d.away || "";
        const home = d.home || "";
        if (away || home) {
          const at = "  at  ";
          let size = story ? 64 : 58;
          while (size > 34 && width(away + at + home, F.display, 500, size) > inner) size -= 2;
          const wa = width(away, F.display, 500, size);
          const wat = width(at, F.display, 500, size);
          const wh = width(home, F.display, 500, size);
          const start = W / 2 - (wa + wat + wh) / 2;
          y += size + 30;
          parts.push(text(start, y, away, { family: F.display, weight: 500, size }));
          parts.push(text(start + wa + wat / 2, y - size * 0.08, "at", { family: F.body, weight: 400, size: size * 0.5, fill: c.muted, anchor: "middle" }));
          parts.push(text(start + wa + wat, y, home, { family: F.display, weight: 500, size }));
          parts.push('<rect x="' + start + '" y="' + (y + 18) + '" width="' + wa + '" height="8" rx="4" fill="' + (d.awayColor || c.muted) + '"/>');
          parts.push('<rect x="' + (start + wa + wat) + '" y="' + (y + 18) + '" width="' + wh + '" height="8" rx="4" fill="' + (d.homeColor || c.muted) + '"/>');
          y += 26;
        }
      }

      // Brass rule with a diamond, like on the site.
      y += 44;
      parts.push('<rect x="' + (W / 2 - 220) + '" y="' + y + '" width="190" height="2" fill="' + c.brass + '"/><rect x="' + (W / 2 + 30) + '" y="' + y + '" width="190" height="2" fill="' + c.brass + '"/>');
      parts.push('<rect x="' + (W / 2 - 9) + '" y="' + (y - 8) + '" width="18" height="18" fill="' + c.brass + '" transform="rotate(45 ' + W / 2 + " " + (y + 1) + ')"/>');
      y += 20;

      if (isParlay) {
        const legs = d.legs.slice(0, 8);
        const rowH = legs.length > 5 ? 62 : 74;
        const size = legs.length > 5 ? 32 : 38;
        y += 30;
        for (const leg of legs) {
          y += rowH;
          parts.push('<rect x="' + (x + 70) + '" y="' + (y - size * 0.95) + '" width="8" height="' + size * 1.15 + '" rx="4" fill="' + (leg.color || c.brass) + '"/>');
          const sel = fit(leg.selection, F.body, 500, size, 24, inner - 230, 1);
          parts.push(text(x + 98, y, sel.lines[0] || "", { family: F.body, weight: 500, size: sel.size }));
          parts.push(text(x + w - 70, y, leg.odds || "", { family: F.mono, weight: 600, size, anchor: "end" }));
        }
        y += 30;
      } else {
        const sel = fit(d.selection || "Your pick", F.display, 700, story ? 128 : 112, 56, inner, 2);
        for (const line of sel.lines) {
          y += sel.size * 1.02;
          parts.push(text(W / 2, y, line, { family: F.display, weight: 700, size: sel.size, anchor: "middle" }));
        }
        y += 8;
      }

      // Odds and where
      y += 84;
      parts.push(text(W / 2, y, d.odds || "", { family: F.mono, weight: 600, size: 72, anchor: "middle" }));
      if (d.book) {
        y += 50;
        parts.push(text(W / 2, y, "best payout at " + d.book, { family: F.body, weight: 400, size: 30, fill: c.muted, anchor: "middle" }));
      }

      // The payout is the hero.
      if (d.payout) {
        y += 76;
        parts.push(text(W / 2, y, "A $100 bet pays", { family: F.body, weight: 400, size: 32, fill: c.muted, anchor: "middle" }));
        const ps = Math.min(story ? 190 : 170, 170 * (inner / Math.max(inner, width(d.payout, F.mono, 700, 170))));
        y += ps * 0.95;
        parts.push(text(W / 2, y, d.payout, { family: F.mono, weight: 700, size: Math.round(ps), fill: c.brass, anchor: "middle", spacing: -0.03 }));
      }

      // Units, result, posted
      const meta = [];
      if (d.units) meta.push(d.units);
      if (d.profit) meta.push(d.profit);
      if (d.posted) meta.push(d.posted);
      if (meta.length) {
        y += 70;
        let line = "";
        meta.forEach((m, i) => (line += (i ? "   ·   " : "") + m));
        parts.push(text(W / 2, y, line, { family: F.body, weight: 400, size: 28, fill: c.muted, anchor: "middle" }));
      }
      y += 80;

      // Fit the card between the header and the footer, centred.
      const cardH = y;
      const room = y1 - y0;
      const scale = Math.min(1, room / cardH);
      const top = y0 + (room - cardH * scale) / 2;
      const s = colours();
      const card =
        '<rect x="' + x + '" y="0" width="' + w + '" height="' + cardH + '" rx="36" fill="' + s.raised + '"/>' +
        '<rect x="' + (x + 20) + '" y="20" width="' + (w - 40) + '" height="' + (cardH - 40) + '" rx="22" fill="none" stroke="' + s.brass + '" stroke-width="3"/>' +
        corner(x + 70, 92, false) + corner(x + w - 70, cardH - 92, true) +
        parts.join("") +
        (d.result === "win" || d.result === "loss" ? stamp(d.result, x + w - 180, 170, 100) : "");
      const tx = (W - W * scale) / 2;
      return '<g transform="translate(' + tx + " " + top + ") scale(" + scale + ')">' + card + "</g>";
    });
  }

  // ---------- Template: weekly record recap ----------
  // A playing card like the pick card: the week's units as the hero number, the
  // results in order, a small units line, three stat tiles and the picks.
  // Losing weeks get exactly the same treatment: numbers in the loss colour, no spin.
  function recap(H, d, assets) {
    const c = colours();
    const story = H > 1500;
    const picks = (d.picks || []).slice(0, story ? 8 : 4);
    const allPicks = d.picks || [];
    const units = Number(String(d.units).replace("−", "-").replace("u", ""));
    const up = units > 0, down = units < 0;
    const unitsColour = up ? c.win : down ? c.lossText : c.ivory;
    const unitsOf = (p) => Number(String(p.profit).replace("−", "-").replace("u", ""));

    return frame(H, "Weekly recap", assets, (y0, y1) => {
      const x = 72, w = W - 144, inner = w - 140, cx = W / 2;
      const parts = [];
      let y = 0;

      // Dates and title
      y += 92;
      parts.push(label(cx, y, d.range || "", 28, c.muted, "middle"));
      const title = fit(d.title || "The week", F.display, 700, story ? 84 : 72, 44, inner, 1);
      y += title.size + 18;
      parts.push(text(cx, y, title.lines[0], { family: F.display, weight: 700, size: title.size, anchor: "middle" }));

      // Hero: the units
      const hero = Number.isFinite(units) ? signed(units, "u") : String(d.units || "");
      const hs = Math.min(story ? 200 : 176, 176 * (inner / Math.max(inner, width(hero, F.mono, 700, 176))));
      y += hs + 26;
      parts.push(text(cx, y, hero, { family: F.mono, weight: 700, size: Math.round(hs), fill: unitsColour, anchor: "middle", spacing: -0.03 }));
      y += 84;
      parts.push(text(cx, y, d.record || "", { family: F.mono, weight: 700, size: 52, anchor: "middle" }));
      y += 38;
      parts.push(label(cx, y, "Wins · Losses · Pushes", 22, c.muted, "middle"));

      // Results strip: one dot per pick, in order
      if (allPicks.length) {
        const shown = allPicks.slice(0, 14);
        const r = shown.length > 10 ? 22 : 26;
        const gap = 10;
        const stripW = shown.length * (2 * r) + (shown.length - 1) * gap;
        let dx = cx - stripW / 2 + r;
        y += 70;
        for (const p of shown) {
          parts.push(resultDot(p.status, dx, y, r));
          dx += 2 * r + gap;
        }
        y += r;
      }

      // Units line across the week
      const series = [0];
      for (const p of allPicks) series.push(series[series.length - 1] + (Number.isFinite(unitsOf(p)) ? unitsOf(p) : 0));
      if (series.length > 2) {
        const sh = story ? 170 : 104;
        y += 48;
        const lo = Math.min(0, ...series), hi = Math.max(0, ...series);
        const span = hi - lo || 1;
        const sx = (i) => x + 70 + (i / (series.length - 1)) * inner;
        const sy = (v) => y + sh - ((v - lo) / span) * sh;
        const path = series.map((v, i) => (i ? "L" : "M") + sx(i).toFixed(1) + " " + sy(v).toFixed(1)).join(" ");
        const area = path + " L" + sx(series.length - 1).toFixed(1) + " " + sy(0).toFixed(1) + " L" + sx(0).toFixed(1) + " " + sy(0).toFixed(1) + " Z";
        parts.push('<path d="' + area + '" fill="' + (down ? c.loss : c.brass) + '" fill-opacity="0.18"/>');
        parts.push('<line x1="' + sx(0) + '" x2="' + sx(series.length - 1) + '" y1="' + sy(0) + '" y2="' + sy(0) + '" stroke="' + c.muted + '" stroke-width="2" stroke-dasharray="6 6"/>');
        parts.push('<path d="' + path + '" fill="none" stroke="' + c.brass + '" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>');
        parts.push('<circle cx="' + sx(series.length - 1) + '" cy="' + sy(series[series.length - 1]) + '" r="10" fill="' + unitsColour + '" stroke="' + c.raised + '" stroke-width="4"/>');
        y += sh;
      }

      // Three tiles
      y += 52;
      const tiles = [["ROI", d.roi || "—"], ["Win rate", d.winRate || "—"], ["Picks", String(allPicks.length || "—")]];
      const tw = (inner - 2 * 20) / 3, th = 128;
      tiles.forEach(([k, v], i) => {
        const tx = x + 70 + i * (tw + 20);
        parts.push('<rect x="' + tx + '" y="' + y + '" width="' + tw + '" height="' + th + '" rx="18" fill="' + c.emerald + '" stroke="' + c.high + '" stroke-width="2"/>');
        parts.push(label(tx + tw / 2, y + 44, k, 22, c.brass, "middle"));
        const vs = Math.min(50, 50 * ((tw - 30) / Math.max(tw - 30, width(v, F.mono, 700, 50))));
        parts.push(text(tx + tw / 2, y + 104, v, { family: F.mono, weight: 700, size: Math.round(vs), anchor: "middle" }));
      });
      y += th;

      // The picks, wins and losses alike
      if (picks.length) {
        y += 30;
        const rowH = 58;
        for (const p of picks) {
          y += rowH;
          parts.push('<rect x="' + (x + 70) + '" y="' + (y - rowH + 14) + '" width="' + inner + '" height="1.5" fill="' + c.high + '"/>');
          parts.push(resultDot(p.status, x + 92, y - 14, 18));
          const sel = fit(p.selection, F.body, 500, 30, 22, inner - 300, 1);
          parts.push(text(x + 124, y - 4, sel.lines[0] || "", { family: F.body, weight: 500, size: sel.size }));
          parts.push(text(x + 70 + inner - 150, y - 4, p.odds || "", { family: F.mono, weight: 600, size: 28, fill: c.muted, anchor: "end" }));
          const pu = unitsOf(p);
          parts.push(text(x + 70 + inner, y - 4, Number.isFinite(pu) ? signed(pu, "u") : p.profit || "", { family: F.mono, weight: 700, size: 28, fill: pu > 0 ? c.win : pu < 0 ? c.lossText : c.muted, anchor: "end" }));
        }
        if (allPicks.length > picks.length) {
          y += 44;
          parts.push(text(cx, y, "+ " + (allPicks.length - picks.length) + " more on the record", { family: F.body, weight: 400, size: 24, fill: c.muted, anchor: "middle" }));
        }
      }
      y += 56;
      parts.push(text(cx, y, "Every pick posted before the game · sharksheet.io/record", { family: F.body, weight: 400, size: 24, fill: c.muted, anchor: "middle" }));
      y += 120; // room for the bottom corner mark

      // Fit the card between header and footer, centred (same as the pick card).
      const cardH = y;
      const room = y1 - y0;
      const scale = Math.min(1, room / cardH);
      const top = y0 + (room - cardH * scale) / 2;
      const card =
        '<rect x="' + x + '" y="0" width="' + w + '" height="' + cardH + '" rx="36" fill="' + c.raised + '"/>' +
        '<rect x="' + (x + 20) + '" y="20" width="' + (w - 40) + '" height="' + (cardH - 40) + '" rx="22" fill="none" stroke="' + c.brass + '" stroke-width="3"/>' +
        corner(x + 70, 92, false) + corner(x + w - 70, cardH - 92, true) +
        parts.join("");
      return '<g transform="translate(' + (W - W * scale) / 2 + " " + top + ") scale(" + scale + ')">' + card + "</g>";
    });
  }

  // ---------- Template: calculator tip card ----------
  function tip(H, d, assets) {
    const c = colours();
    const story = H > 1500;
    return frame(H, "Calculator tip", assets, (y0, y1) => {
      const parts = [];
      let y = y0 + 40;
      const head = fit(d.headline || "", F.display, 700, story ? 104 : 92, 52, W - 144, 4);
      for (const line of head.lines) {
        y += head.size * 1.05;
        parts.push(text(72, y, line, { family: F.display, weight: 700, size: head.size }));
      }
      y += 40;
      const body = fit(d.body || "", F.body, 400, 38, 28, W - 144, story ? 7 : 5);
      for (const line of body.lines) {
        y += body.size * 1.45;
        parts.push(text(72, y, line, { family: F.body, weight: 400, size: body.size, fill: c.muted }));
      }

      const rows = (d.rows || []).slice(0, 5);
      if (rows.length) {
        y += 56;
        const boxH = rows.length * 78 + 50;
        parts.push('<rect x="72" y="' + y + '" width="' + (W - 144) + '" height="' + boxH + '" rx="24" fill="' + c.raised + '" stroke="' + c.high + '" stroke-width="2"/>');
        let ry = y + 25;
        rows.forEach(([k, v], i) => {
          ry += 78;
          parts.push(text(112, ry - 26, k, { family: F.body, weight: 400, size: 32, fill: c.muted }));
          parts.push(text(W - 112, ry - 24, v, { family: F.mono, weight: 700, size: 40, fill: i === rows.length - 1 ? c.brass : c.ivory, anchor: "end" }));
          if (i < rows.length - 1) parts.push('<rect x="112" y="' + (ry + 1) + '" width="' + (W - 224) + '" height="2" fill="' + c.high + '"/>');
        });
        y += boxH;
      }
      y = Math.min(y + 110, y1 - 10);
      parts.push(label(72, y, d.cta || "Free calculators · sharksheet.io/tools", 32));
      return parts.join("");
    });
  }

  const TEMPLATES = { pick: pickCard, recap, tip };

  // ---------- Assets: logo, chips, fonts ----------
  let assetsPromise = null;
  function toDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  /** Logo (as a data URL, so it survives export) and the 5 chip SVGs. */
  function assets() {
    if (!assetsPromise) {
      assetsPromise = (async () => {
        const logo = await toDataUrl(await (await fetch("/brand/logo/6-lockups/sharksheet-horizontal-dark.svg")).blob());
        const chips = {};
        await Promise.all(
          ["straight", "parlay", "prop", "sharp", "arb"].map(async (k) => {
            chips[k] = (await (await fetch("/brand/badges/" + k + ".svg")).text()).replace(/<title[^>]*>[^<]*<\/title>/, "");
          })
        );
        return { logo, chips };
      })();
    }
    return assetsPromise;
  }

  let fontCssPromise = null;
  /** The Latin subsets of our Google Fonts, as @font-face rules with the font files inlined. */
  function embeddedFonts() {
    if (!fontCssPromise) {
      fontCssPromise = (async () => {
        const css = await (await fetch(FONT_CSS)).text();
        const blocks = css.split("/* ").filter((b) => b.startsWith("latin */")).map((b) => b.slice(b.indexOf("@font-face")));
        const cache = {};
        const out = [];
        for (const b of blocks) {
          const url = (b.match(/url\(([^)]+)\)/) || [])[1];
          if (!url) continue;
          cache[url] = cache[url] || toDataUrl(await (await fetch(url)).blob());
          out.push(b.replace(url, await cache[url]));
        }
        return out.join("\n");
      })();
    }
    return fontCssPromise;
  }

  /** Wait for the page fonts so text is measured correctly. */
  function ready() {
    return Promise.all([
      document.fonts.load('700 100px "Playfair Display"'),
      document.fonts.load('500 100px "Playfair Display"'),
      document.fonts.load('600 100px "Oswald"'),
      document.fonts.load('400 100px "Inter"'),
      document.fonts.load('500 100px "Inter"'),
      document.fonts.load('600 100px "JetBrains Mono"'),
      document.fonts.load('700 100px "JetBrains Mono"'),
      assets(),
    ]);
  }

  async function render(kind, format, data) {
    await ready();
    return TEMPLATES[kind](SIZES[format], data, await assets());
  }

  async function exportSvg(kind, format, data) {
    await ready();
    const a = Object.assign({}, await assets(), { fontCss: await embeddedFonts() });
    return TEMPLATES[kind](SIZES[format], data, a);
  }

  async function toPng(svg, w = W, h) {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      await new Promise((r) => setTimeout(r, 150)); // let the embedded fonts settle before drawing
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      return await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  window.Social = { render, exportSvg, toPng, SIZES, W };
})();
