/*
  pick-page — serves /pick/:id with that pick's title and share tags filled in,
  so links preview properly on X, iMessage, Instagram DMs and so on.

  It takes the static /pick/index.html, swaps the <title>, description and
  og: tags, and returns it. The page's own JavaScript then draws the card.
  Uses the PUBLIC anon key: picks are public anyway.

  Needs: SUPABASE_URL, SUPABASE_ANON_KEY.
*/
import { createDb } from "./lib/supabase.mjs";

const SITE = "https://sharksheet.io";

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function american(n) {
  return n > 0 ? "+" + n : String(n);
}

/** Replace the content="" of a <meta> tag, or the href of the canonical link. */
function setMeta(html, attr, name, value) {
  const re = new RegExp('(<meta ' + attr + '="' + name + '" content=")[^"]*(")');
  return html.replace(re, "$1" + esc(value) + "$2");
}

export function fillTemplate(html, pick) {
  const url = SITE + "/pick/" + pick.id;
  const result = { win: "PAID", loss: "Bust", push: "Push", void: "Void", pending: "Pending" }[pick.status];
  const title = pick.selection + " " + american(pick.odds_american) + " · Sharksheet pick #" + pick.id;
  const posted = new Date(pick.created_at).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const description =
    result + ". " + pick.event_name + ". " + Number(pick.units) + "u" + (pick.book ? " at " + pick.book : "") +
    ". Posted " + posted + ", before the game. Every Sharksheet pick is on the public record.";

  let out = html.replace(/<title>[^<]*<\/title>/, "<title>" + esc(title) + "</title>");
  out = setMeta(out, "name", "description", description);
  out = setMeta(out, "property", "og:title", title);
  out = setMeta(out, "property", "og:description", description);
  out = setMeta(out, "property", "og:url", url);
  out = out.replace(/(<link rel="canonical" href=")[^"]*(")/, "$1" + url + "$2");
  return out;
}

export default async (req, context) => {
  const id = context.params.id;
  const template = await fetch(new URL("/pick/index.html", req.url));
  let html = await template.text();
  let status = 200;
  let maxAge = 60;

  if (/^\d+$/.test(id)) {
    try {
      const db = createDb({ key: process.env.SUPABASE_ANON_KEY });
      const rows = await db.select(
        "picks",
        "id=eq." + id + "&select=id,selection,odds_american,units,book,event_name,status,created_at"
      );
      if (rows.length) {
        html = fillTemplate(html, rows[0]);
        if (rows[0].status !== "pending") maxAge = 600; // graded picks rarely change
      } else {
        status = 404;
      }
    } catch (err) {
      console.error("pick-page", err.message); // still serve the page; the browser will load the pick itself
    }
  } else {
    status = 404;
  }

  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // Browsers always re-check; Netlify's CDN keeps a copy briefly.
      "cache-control": "public, max-age=0, must-revalidate",
      "netlify-cdn-cache-control": "public, s-maxage=" + maxAge + ", stale-while-revalidate=600",
    },
  });
};

export const config = { path: "/pick/:id", preferStatic: true };
